import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const emDash = "\u2014";

/** Comments are not read by users or the AI, so only strings and JSX text are checked. */
export const noEmDashCopy = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Disallow em dashes in strings and JSX text that users or the AI read." },
  },
  create(context) {
    function check(node: ESTree.Node, text: string | null) {
      // A lone dash stands for an empty value in a table.
      if (text !== null && text.trim() !== emDash && text.includes(emDash)) {
        context.report({
          node,
          message: "Use a period, comma, colon or parentheses instead of an em dash.",
        });
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") {
          check(node, node.value);
        }
      },
      TemplateElement: (node) => check(node, node.value.cooked),
      JSXText: (node) => check(node, node.value),
    };
  },
});
