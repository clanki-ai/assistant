import { defineRule } from "vite-plus/lint/plugins";

/** What `packages/contracts/src/schema.ts` has a safer form of, and why. */
const INSTEAD = new Map([
  ["Number", "`Schema.Finite` or `Schema.Int`: it accepts `NaN` and infinity"],
  ["NumberFromString", "`Schema.FiniteFromString`: it accepts `NaN` and infinity"],
  ["optional", "`Schema.optionalKey`: it tells the AI that the field may be `null`"],
  ["withDecodingDefault", "`withDefault`: it tells the AI that the field may be `null`"],
  ["withDecodingDefaultKey", "`withDefault`: it does not tell the AI the default"],
  ["Trim", "`trimmed`: it does not tell the AI the limits that follow"],
  ["Record", "`recordOf`: it keeps `__proto__`"],
  ["StructWithRest", "`recordWith`: it keeps `__proto__`"],
]);

/** The schemas of the contracts check input from outside, and describe the tools of the AI to it. */
export const noRawSchema = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Use the helpers of `schema.ts` where Effect Schema accepts too much." },
  },
  create(context) {
    const otherName = "Write `Schema.` in front, or the lint rule does not see what you use.";
    return {
      ImportDeclaration(node) {
        const [imported] = node.specifiers;
        if (
          node.source.value === "effect/Schema" &&
          (imported?.type !== "ImportNamespaceSpecifier" || imported.local.name !== "Schema")
        ) {
          context.report({ node, message: otherName });
        }
      },
      VariableDeclarator(node) {
        if (node.init?.type === "Identifier" && node.init.name === "Schema") {
          context.report({ node, message: otherName });
        }
      },
      MemberExpression(node) {
        const { object, property } = node;
        if (object.type !== "Identifier" || object.name !== "Schema") {
          return;
        }
        if (node.computed || property.type !== "Identifier") {
          context.report({ node, message: otherName });
          return;
        }
        const instead = INSTEAD.get(property.name);
        if (instead) {
          context.report({
            node,
            message: `Instead of \`Schema.${property.name}\`, use ${instead}.`,
          });
        }
      },
      CallExpression(node) {
        const [fields] = node.arguments;
        if (
          /^Schema\s*\.\s*Struct$/.test(context.sourceCode.getText(node.callee)) &&
          fields?.type === "ObjectExpression" &&
          fields.properties.length === 0
        ) {
          context.report({
            node,
            message: "`Schema.Struct({})` accepts every value but null. Use `strictStruct({})`.",
          });
        }
      },
    };
  },
});
