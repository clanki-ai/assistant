import { defineRule, type ESTree } from "vite-plus/lint/plugins";

/** The functions that check the session, and where they are. */
const sessionChecks = new Map([
  ["runAuthenticatedApiEffect", "#/lib/api/effect.ts"],
  ["runAuthenticatedApiHandler", "#/lib/api/authenticated.ts"],
  ["runDesktopApiEffect", "#/lib/api/effect.ts"],
]);

/** Under another name, a check of any session could look like that of the desktop app. */
function isSessionCheck(specifier: ESTree.Node, source: string): boolean {
  return (
    specifier.type === "ImportSpecifier" &&
    specifier.imported.type === "Identifier" &&
    specifier.imported.name === specifier.local.name &&
    sessionChecks.get(specifier.local.name) === source
  );
}

/** Whether it only takes parts of the context by their name, without a default that would do work. */
function isPlainContext(param: ESTree.Node | undefined): boolean {
  return (
    param?.type === "ObjectPattern" &&
    param.properties.every(
      (part) => part.type === "Property" && part.shorthand && part.value.type === "Identifier",
    )
  );
}

/**
 * Whether the handler is `({ request }) => runAuthenticatedApiEffect(request, () => …)` and nothing
 * else. In any other form, something could run before the check, or go on without its outcome.
 */
function checksSession(handler: ESTree.Node, imported: Set<string>): boolean {
  if (handler.type !== "ArrowFunctionExpression" || handler.body.type !== "CallExpression") {
    return false;
  }
  const { callee, arguments: given } = handler.body;
  const [request, work] = given;
  return (
    handler.params.length === 1 &&
    isPlainContext(handler.params[0]) &&
    callee.type === "Identifier" &&
    imported.has(callee.name) &&
    given.length === 2 &&
    request?.type === "Identifier" &&
    request.name === "request" &&
    work !== undefined &&
    isFunction(work)
  );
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
    const importedChecks = new Set<string>();

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (isList && node.source.value.startsWith("./routes/")) {
            importedRoutes.add(specifier.local.name);
          }
          if (isSessionCheck(specifier, node.source.value)) {
            importedChecks.add(specifier.local.name);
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
          } else if (!checksSession(handler.value, importedChecks)) {
            context.report({
              node: handler.key,
              message:
                "Check the session in this handler: write it as `({ request }) => runAuthenticatedApiEffect(request, () => …)`, with nothing around it, the work in place, and the import under its own name. Exceptions belong in `lib/auth-policy.ts`.",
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
