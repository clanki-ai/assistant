import { defineRule } from "vite-plus/lint/plugins";

import { isInEffect } from "./in-effect.ts";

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
