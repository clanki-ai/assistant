import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { propertyName } from "./test-files.ts";

/** These give a handler every error. `Effect.catchTag()` names the one that it is about. */
const catchesAll = new Set(["catch", "catchCause", "catchDefect"]);
/** These have no handler that sees the error. */
const dropsAll = new Set(["ignore", "ignoreCause", "orElseSucceed"]);

function ignoresItsError(handler: ESTree.Node | undefined) {
  return (
    (handler?.type === "ArrowFunctionExpression" || handler?.type === "FunctionExpression") &&
    handler.params.length === 0
  );
}

export const noDroppedEffectError = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow recovering from every error of an effect without a look at it.",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const name = propertyName(node);
        if (node.object.type !== "Identifier" || node.object.name !== "Effect" || !name) {
          return;
        }
        const call = node.parent.type === "CallExpression" ? node.parent : undefined;
        if (
          dropsAll.has(name) ||
          (catchesAll.has(name) && ignoresItsError(call?.arguments.at(-1)))
        ) {
          context.report({
            node,
            message:
              "This drops every error, also those of code that is added later. Recover from the one you expect with `Effect.catchTag()`, or report it.",
          });
        }
      },
    };
  },
});
