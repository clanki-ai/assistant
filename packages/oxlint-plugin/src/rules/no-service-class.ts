import { defineRule, type ESTree } from "vite-plus/lint/plugins";

export const noServiceClass = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow classes for the services of Effect." },
  },
  create(context) {
    function check({ superClass }: ESTree.Class) {
      if (superClass && /^Context\s*\.\s*Service\b/.test(context.sourceCode.getText(superClass))) {
        context.report({
          node: superClass,
          message:
            "Write a service as `const X = Context.Service<X, Shape>(key)`, with `type X = { readonly _: unique symbol }`. See `Db` in `packages/db/src/service.ts`.",
        });
      }
    }
    return { ClassDeclaration: check, ClassExpression: check };
  },
});
