import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const write = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

function isSql(tag: ESTree.Expression) {
  return (
    (tag.type === "Identifier" && tag.name === "sql") ||
    (tag.type === "MemberExpression" &&
      tag.object.type === "Identifier" &&
      tag.object.name === "sql" &&
      tag.property.type === "Identifier" &&
      tag.property.name === "raw")
  );
}

const message =
  "Write rows only through the rows module, so that the automation runs they start are saved with them.";

/** The lint config turns this off for the rows module itself. */
export const rowsOnlyWrites = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Allow SQL that writes rows only in the rows module." },
  },
  create(context) {
    return {
      TaggedTemplateExpression(node) {
        if (isSql(node.tag) && write.test(node.quasi.quasis[0]?.value.raw ?? "")) {
          context.report({ node, message });
        }
      },
      CallExpression(node) {
        const [first] = node.arguments;
        if (
          isSql(node.callee) &&
          first?.type === "Literal" &&
          typeof first.value === "string" &&
          write.test(first.value)
        ) {
          context.report({ node, message });
        }
      },
    };
  },
});
