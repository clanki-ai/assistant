import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { rootName } from "./test-files.ts";

/** Whether this runs in Effect: somewhere in what a function of the `Effect` module is called with. */
function isInEffect(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && rootName(current.callee) === "Effect") {
      return true;
    }
  }
  return false;
}

export const noGetDbInEffect = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `getDb()` in Effect, which has the service `Db`." },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "getDb" && isInEffect(node)) {
          context.report({
            node,
            message:
              "Use `query((db) => …)` from `@clanki/db/service`. `getDb()` hides that this needs the database, and a stop does not wait for its statement.",
          });
        }
      },
    };
  },
});
