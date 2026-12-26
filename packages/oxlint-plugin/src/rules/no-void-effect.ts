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

/** The variable that `void` is in front of, or the function whose result that is. */
function nameOf(node: ESTree.Expression): string | null {
  const { type } = node;
  if (type === "CallExpression") {
    return nameOf(node.callee);
  }
  return type === "Identifier" ? node.name : null;
}

/**
 * Without types, so it also refuses a promise whose errors nobody handles. The option `from` is for
 * code that is mostly promises: it then only refuses what comes from modules that start with that.
 */
export const noVoidEffect = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `void` where it can hide an effect that nobody runs." },
    schema: [
      {
        type: "object",
        properties: { from: { type: "string" } },
        required: ["from"],
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const [options] = context.options;
    const from =
      typeof options === "object" && options !== null && !Array.isArray(options)
        ? options.from
        : undefined;
    const imported = new Set<string | null>();
    return {
      ImportDeclaration(node) {
        if (typeof from === "string" && node.source.value.startsWith(from)) {
          for (const { local } of node.specifiers) {
            imported.add(local.name);
          }
        }
      },
      UnaryExpression(node) {
        if (
          node.operator === "void" &&
          canBeEffect(node.argument) &&
          (from === undefined || imported.has(nameOf(node.argument))) &&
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
