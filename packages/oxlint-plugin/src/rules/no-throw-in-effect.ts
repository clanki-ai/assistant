import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { rootName } from "./test-files.ts";

const functions = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

function enclosingFunction(node: ESTree.Node): ESTree.Node | null {
  let current = node.parent;
  while (current && !functions.has(current.type)) {
    current = current.parent;
  }
  return current;
}

/** For the body of `Effect.gen()`, `Effect.fn()` and `Effect.fnUntraced()`. */
export const noThrowInEffect = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `throw` in a generator of Effect." },
  },
  create(context) {
    return {
      ThrowStatement(node) {
        const generator = enclosingFunction(node);
        if (
          generator?.type === "FunctionExpression" &&
          generator.generator &&
          generator.parent.type === "CallExpression" &&
          rootName(generator.parent.callee) === "Effect"
        ) {
          context.report({
            node,
            message:
              "`throw` makes this an unexpected error, which the type does not show and a route answers with a 500. Use `return yield* Effect.fail(error)`, or `Effect.die(error)` when that is meant.",
          });
        }
      },
    };
  },
});
