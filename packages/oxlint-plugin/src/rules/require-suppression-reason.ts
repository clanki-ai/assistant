import { defineRule } from "vite-plus/lint/plugins";

export const requireSuppressionReason = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Require every lint suppression to say why." },
  },
  create(context) {
    return {
      Program() {
        for (const directive of context.sourceCode.getDisableDirectives().directives) {
          if (directive.type !== "enable" && directive.justification.trim() === "") {
            context.report({
              loc: directive.node.loc,
              message: "Say why: end the directive with `-- reason`.",
            });
          }
        }
      },
    };
  },
});
