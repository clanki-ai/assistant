import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { isInEffect } from "./in-effect.ts";
import { propertyName } from "./test-files.ts";

/** Only a promise has these. */
const promiseMethods = new Set(["then", "catch", "finally"]);

function canBeEffect(node: ESTree.Expression): boolean {
  if (node.type !== "CallExpression") {
    return node.type === "Identifier" || node.type === "MemberExpression";
  }
  const { callee } = node;
  return callee.type !== "MemberExpression" || !promiseMethods.has(propertyName(callee) ?? "");
}

/** Without types, so it also refuses a promise whose errors nobody handles. */
export const noVoidEffect = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `void` where it can hide an effect that nobody runs." },
  },
  create(context) {
    return {
      UnaryExpression(node) {
        if (
          node.operator === "void" &&
          canBeEffect(node.argument) &&
          (node.parent.type === "ExpressionStatement" || isInEffect(node))
        ) {
          context.report({
            node,
            message:
              "`void` hides an effect that never runs from the other checks. Run an effect with `yield*`. Handle the errors of a promise with `.catch()`. Leave `void` out for anything else.",
          });
        }
      },
    };
  },
});
