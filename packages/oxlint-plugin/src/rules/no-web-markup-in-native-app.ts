import { defineRule, type ESTree } from "vite-plus/lint/plugins";

function canBeText(node: ESTree.Node): boolean {
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" && node.value.trim() !== "";
    case "TemplateLiteral":
      return true;
    case "ConditionalExpression":
      return canBeText(node.consequent) || canBeText(node.alternate);
    case "LogicalExpression":
      return canBeText(node.left) || canBeText(node.right);
    default:
      return false;
  }
}

function parentElement(node: ESTree.Node): ESTree.JSXElement | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "JSXElement") {
      return parent;
    }
    if (parent.type === "JSXAttribute") {
      return null;
    }
  }
  return null;
}

/** An item of a native menu or toolbar is not a view, but tells iOS what to write. */
const TAKES_TEXT = /Text$|^Stack\.Toolbar\.(MenuAction|Button)$/;

export const noWebMarkupInNativeApp = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Use `Text` for text, and no web elements, in the native app." },
  },
  create(context) {
    const checkText = (node: ESTree.Node) => {
      const parent = parentElement(node);
      if (parent && !TAKES_TEXT.test(context.sourceCode.getText(parent.openingElement.name))) {
        context.report({
          node,
          message:
            "React Native shows text only inside `Text`. Wrap this in `BodyText`, or in another component whose name ends in `Text`.",
        });
      }
    };
    return {
      JSXText(node) {
        if (node.value.trim() !== "") {
          checkText(node);
        }
      },
      JSXExpressionContainer(node) {
        if (node.parent.type !== "JSXAttribute" && canBeText(node.expression)) {
          checkText(node);
        }
      },
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && /^[a-z]/.test(node.name.name)) {
          context.report({
            node: node.name,
            message: `React Native has no \`<${node.name.name}>\` and throws when it renders one. Use a component of \`react-native\`, such as \`View\`, \`Text\` or \`Pressable\`.`,
          });
        }
      },
    };
  },
});
