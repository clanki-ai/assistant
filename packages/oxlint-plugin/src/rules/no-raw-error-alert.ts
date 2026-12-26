import { defineRule } from "vite-plus/lint/plugins";

/** `ErrorAlert` makes every error say what failed, in the same way. */
export const noRawErrorAlert = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Show errors with `ErrorAlert` instead of a destructive `Alert`." },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "Alert") {
          return;
        }
        const variant = node.attributes.find(
          (attribute) =>
            attribute.type === "JSXAttribute" &&
            attribute.name.type === "JSXIdentifier" &&
            attribute.name.name === "variant",
        );
        if (variant && /["'`]destructive["'`]/.test(context.sourceCode.getText(variant))) {
          context.report({
            node,
            message: "Use `ErrorAlert`, with a title that names what failed.",
          });
        }
      },
    };
  },
});
