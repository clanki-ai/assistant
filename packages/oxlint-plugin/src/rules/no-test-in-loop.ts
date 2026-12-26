import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const testFunctions = new Set(["describe", "it", "test"]);
const loops = new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement"]);
const functions = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

/** `it`, `describe.skip`, `it.runIf(…)` and the like, but not `it.each(…)`. */
function testName(callee: ESTree.Expression): string | undefined {
  if (callee.type === "Identifier") {
    return testFunctions.has(callee.name) ? callee.name : undefined;
  }
  if (callee.type === "CallExpression") {
    return testName(callee.callee);
  }
  if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") {
    return undefined;
  }
  return callee.property.name === "each" ? undefined : testName(callee.object);
}

function isInsideLoop(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (loops.has(current.type)) {
      return true;
    }
    // A call ends the search, so the inner call of `it.runIf(…)(…)` is not reported again.
    if (functions.has(current.type) || current.type === "CallExpression") {
      return false;
    }
  }
  return false;
}

export const noTestInLoop = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Disallow declaring tests in a loop; use `it.each` or `describe.each`." },
  },
  create(context) {
    if (!testFile.test(context.filename)) {
      return {};
    }
    return {
      CallExpression(node) {
        const name = testName(node.callee);
        if (name !== undefined && isInsideLoop(node)) {
          context.report({
            node: node.callee,
            message: `Do not call \`${name}\` in a loop. Use \`${name}.each(cases)\` instead.`,
          });
        }
      },
    };
  },
});
