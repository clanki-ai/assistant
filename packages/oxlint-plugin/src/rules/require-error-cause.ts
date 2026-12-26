import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const functions = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

/** The `catch` whose error a `throw` replaces, unless a function lies in between. */
function enclosingCatch(node: ESTree.Node): ESTree.CatchClause | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CatchClause") {
      return current;
    }
    if (functions.has(current.type)) {
      return undefined;
    }
  }
  return undefined;
}

function hasCause(node: ESTree.NewExpression) {
  return node.arguments.some(
    (argument) =>
      argument.type === "ObjectExpression" &&
      argument.properties.some(
        (property) =>
          property.type === "SpreadElement" ||
          (property.key.type === "Identifier" && property.key.name === "cause"),
      ),
  );
}

export const requireErrorCause = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Require a new error thrown in a `catch` to keep the caught one as `cause`.",
    },
  },
  create(context) {
    return {
      ThrowStatement(node) {
        const { argument } = node;
        if (
          argument.type === "NewExpression" &&
          argument.callee.type === "Identifier" &&
          argument.callee.name.endsWith("Error") &&
          enclosingCatch(node)?.param &&
          !hasCause(argument)
        ) {
          context.report({
            node: argument,
            message:
              "Keep the caught error: pass `{ cause: error }`, so that logs and Sentry show where it began.",
          });
        }
      },
    };
  },
});
