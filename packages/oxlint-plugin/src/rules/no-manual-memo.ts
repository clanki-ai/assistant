import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const memoHooks = new Set(["useCallback", "useMemo"]);
const memoDirectives = new Set(["use memo", "use no memo", "use no forget"]);

function memoHookName(callee: ESTree.Expression): string | undefined {
  if (callee.type === "Identifier") {
    return memoHooks.has(callee.name) ? callee.name : undefined;
  }
  if (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "React" &&
    callee.property.type === "Identifier" &&
    memoHooks.has(callee.property.name)
  ) {
    return callee.property.name;
  }
  return undefined;
}

export const noManualMemo = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow `useMemo`, `useCallback` and memo directives; the React Compiler memoizes.",
    },
  },
  create(context) {
    return {
      ExpressionStatement(node) {
        if (typeof node.directive === "string" && memoDirectives.has(node.directive)) {
          context.report({
            node,
            message: `Drop "${node.directive}": change the code so that the React Compiler handles it by itself.`,
          });
        }
      },
      CallExpression(node) {
        const name = memoHookName(node.callee);
        if (name !== undefined) {
          context.report({
            node: node.callee,
            message: `Drop \`${name}\`: the React Compiler memoizes. Write the plain value or function.`,
          });
        }
      },
    };
  },
});
