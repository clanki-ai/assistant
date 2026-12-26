import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const directivePattern =
  /^\s*\*?\s*(?:(?:oxlint|eslint)-(?:disable|enable)|@ts-(?:expect-error|ignore|nocheck))/;
const typeScriptDirective = /^\s*\*?\s*@ts-(?:expect-error|ignore|nocheck)(?![\w-])(.*)$/s;
const emptyComment = /^[\s*]*$/;

export const requireSuppressionReason = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Require every lint or type-checker suppression to say why." },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      Program() {
        const comments = sourceCode.getAllComments();
        const ownLineByEndLine = new Map<number, ESTree.Comment>();
        for (const comment of comments) {
          const { line, column } = comment.loc.start;
          if ((sourceCode.lines[line - 1] ?? "").slice(0, column).trim() === "") {
            ownLineByEndLine.set(comment.loc.end.line, comment);
          }
        }

        // A comment above explains the directive, even with other directives in between.
        function explainedAbove(directive: ESTree.Comment) {
          let above = ownLineByEndLine.get(directive.loc.start.line - 1);
          while (above && (directivePattern.test(above.value) || emptyComment.test(above.value))) {
            above = ownLineByEndLine.get(above.loc.start.line - 1);
          }
          return above !== undefined;
        }

        for (const directive of sourceCode.getDisableDirectives().directives) {
          if (
            directive.type === "enable" ||
            directive.justification.trim() !== "" ||
            explainedAbove(directive.node)
          ) {
            continue;
          }
          context.report({
            loc: directive.node.loc,
            message:
              "Say why: end the directive with `-- reason` or put a comment on the line above.",
          });
        }

        for (const comment of comments) {
          const reason = typeScriptDirective
            .exec(comment.value)?.[1]
            ?.replace(/^[\s:-]+/, "")
            .trim();
          if (reason !== "" || explainedAbove(comment)) {
            continue;
          }
          context.report({
            loc: comment.loc,
            message:
              "Say why: write the reason after the directive or in a comment on the line above.",
          });
        }
      },
    };
  },
});
