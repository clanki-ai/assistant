import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const shapeMessage =
  'Write an API route as `export const filmsRoute = defineRoute(filmsApi, { GET: … })`, with `defineRoute` from "#/api/route.ts". It checks the session, which another shape can leave out. Exceptions belong in `lib/auth-policy.ts`.';

/** Under another name, or from another module, it could be something that checks no session. */
function isDefineRoute(specifier: ESTree.Node, source: string): boolean {
  return (
    source === "#/api/route.ts" &&
    specifier.type === "ImportSpecifier" &&
    specifier.imported.type === "Identifier" &&
    specifier.imported.name === "defineRoute" &&
    specifier.local.name === "defineRoute"
  );
}

export const apiRouteRequiresSession = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require every API route to come from `defineRoute`, which checks the session.",
    },
  },
  create(context) {
    const reportShape = (node: ESTree.Node) => context.report({ node, message: shapeMessage });
    const isList = context.filename.endsWith("api/routes.ts");
    const importedRoutes = new Set<string>();
    let hasDefineRoute = false;

    const isRouteDefinition = (node: ESTree.Node | null | undefined) =>
      hasDefineRoute &&
      node?.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      node.callee.name === "defineRoute";

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (isList && node.source.value.startsWith("./routes/")) {
            importedRoutes.add(specifier.local.name);
          }
          if (isDefineRoute(specifier, node.source.value)) {
            hasDefineRoute = true;
          }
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
    };
  },
});
