import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { rootName } from "./test-files.ts";

const sessionChecks = new Set([
  "requireSession",
  "requireUserId",
  "runAuthenticatedApiEffect",
  "runAuthenticatedApiHandler",
  "runDesktopApiHandler",
]);

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === "object" && value !== null && "type" in value;
}

/** An effect that is a statement of its own never runs, whatever is in it. */
function isForgottenEffect(node: ESTree.Node): boolean {
  if (node.type !== "ExpressionStatement") {
    return false;
  }
  let { expression } = node;
  if (
    (expression.type === "UnaryExpression" ||
      (expression.type === "YieldExpression" && !expression.delegate)) &&
    expression.argument
  ) {
    expression = expression.argument;
  }
  const root = expression.type === "CallExpression" ? rootName(expression) : undefined;
  return root === "attempt" || root === "Effect";
}

function checksSession(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((child) => checksSession(child));
  }
  if (!isNode(value) || isForgottenEffect(value)) {
    return false;
  }
  if (
    value.type === "CallExpression" &&
    value.callee.type === "Identifier" &&
    sessionChecks.has(value.callee.name)
  ) {
    return true;
  }
  return Object.entries(value).some(([key, child]) => key !== "parent" && checksSession(child));
}

const shapeMessage =
  "Write an API route as `export const filmsRoute = defineRoute(filmsApi, { GET: … })`, with every handler in place. In another shape, its session checks cannot be checked.";

function isRouteDefinition(node: ESTree.Node | null | undefined): node is ESTree.CallExpression {
  return (
    node?.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "defineRoute"
  );
}

/**
 * For the API routes and the list of them. A route has only one shape, so that no handler can escape
 * this rule. The lint config says which files these are.
 */
export const apiRouteRequiresSession = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require every API handler to check the session itself." },
  },
  create(context) {
    const reportShape = (node: ESTree.Node) => context.report({ node, message: shapeMessage });
    const isList = context.filename.endsWith("api/routes.ts");
    const importedRoutes = new Set<string>();

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (isList && node.source.value.startsWith("./routes/")) {
            importedRoutes.add(specifier.local.name);
          }
        }
      },
      Identifier(node) {
        if (node.name !== "defineRoute") {
          return;
        }
        const { parent } = node;
        const isImport = parent.type === "ImportSpecifier" && parent.local.name === "defineRoute";
        const isCall = isRouteDefinition(parent) && parent.callee === node;
        if (!isImport && !isCall) {
          reportShape(node);
        }
      },
      ExportNamedDeclaration(node) {
        if (isList || node.exportKind === "type") {
          return;
        }
        const { declaration } = node;
        if (
          declaration?.type !== "VariableDeclaration" ||
          !declaration.declarations.every(({ init }) => isRouteDefinition(init))
        ) {
          reportShape(node);
        }
      },
      ExportDefaultDeclaration: reportShape,
      ExportAllDeclaration: reportShape,
      ArrayExpression(node) {
        if (!isList) {
          return;
        }
        for (const element of node.elements) {
          if (element?.type !== "Identifier" || !importedRoutes.has(element.name)) {
            reportShape(element ?? node);
          }
        }
      },
      CallExpression(node) {
        if (!isRouteDefinition(node)) {
          return;
        }
        const handlers = node.arguments.at(1);
        if (handlers?.type !== "ObjectExpression") {
          reportShape(node);
          return;
        }
        for (const handler of handlers.properties) {
          if (handler.type !== "Property" || !isFunction(handler.value)) {
            reportShape(handler);
          } else if (!checksSession(handler.value)) {
            context.report({
              node: handler.key,
              message:
                "Check the session in this handler with `runAuthenticatedApiHandler` or `requireUserId`. Exceptions belong in `lib/auth-policy.ts`.",
            });
          }
        }
      },
    };
  },
});

function isFunction(node: ESTree.Node): boolean {
  return node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";
}
