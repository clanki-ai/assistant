import { defineRule } from "vite-plus/lint/plugins";

const functions = new Set(["ArrowFunctionExpression", "FunctionExpression"]);

/** Drizzle's `transaction(callback)`. The database client's own `transaction("write")` is fine. */
export const noDbTransaction = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `db.transaction()`, which throws; use `db.batch()`." },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        const [first] = node.arguments;
        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          callee.property.name === "transaction" &&
          first &&
          functions.has(first.type)
        ) {
          context.report({
            node: callee.property,
            message:
              "`db.transaction()` throws, because it can lose writes after the database was busy. Write the statements in one `db.batch()`.",
          });
        }
      },
    };
  },
});
