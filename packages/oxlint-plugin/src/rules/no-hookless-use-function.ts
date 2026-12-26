import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const hookName = /^use[A-Z]/;
// A bare `use` is React's `use(promise or context)`, which is a hook too.
const hookCallee = /^use(?:[A-Z]|$)/;

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === "object" && value !== null && "type" in value;
}

function isHookCallee(callee: ESTree.Expression): boolean {
  if (callee.type === "Identifier") {
    return hookCallee.test(callee.name);
  }
  return (
    callee.type === "MemberExpression" &&
    callee.property.type === "Identifier" &&
    hookCallee.test(callee.property.name)
  );
}

/** A hook called in a nested function runs when that function runs, not while rendering. */
function callsHook(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((child) => callsHook(child));
  }
  if (!isNode(value)) {
    return false;
  }
  if (
    value.type === "FunctionDeclaration" ||
    value.type === "FunctionExpression" ||
    value.type === "ArrowFunctionExpression"
  ) {
    return false;
  }
  if (value.type === "CallExpression" && isHookCallee(value.callee)) {
    return true;
  }
  return Object.entries(value).some(([key, child]) => key !== "parent" && callsHook(child));
}

export const noHooklessUseFunction = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `use*` functions that call no hooks; the React Compiler compiles only those that do.",
    },
  },
  create(context) {
    function check(name: string, fn: FunctionNode, node: ESTree.Node) {
      if (hookName.test(name) && !callsHook(fn.body)) {
        context.report({
          node,
          message: `\`${name}\` calls no hooks, so the React Compiler skips it. Rename it to a plain function, or call the hook it depends on in it.`,
        });
      }
    }
    return {
      FunctionDeclaration(node) {
        if (node.id) {
          check(node.id.name, node, node.id);
        }
      },
      VariableDeclarator(node) {
        if (
          node.id.type === "Identifier" &&
          (node.init?.type === "ArrowFunctionExpression" ||
            node.init?.type === "FunctionExpression")
        ) {
          check(node.id.name, node.init, node.id);
        }
      },
    };
  },
});
