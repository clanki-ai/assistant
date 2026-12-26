import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { propertyName, rootName, testFile } from "./test-files.ts";

const testFunctions = new Set(["describe", "it", "test"]);
const hooks = new Set(["afterAll", "afterEach", "beforeAll", "beforeEach"]);
const skips = new Set(["only", "skip", "todo"]);
const timeoutOptions = new Set(["retry", "timeout"]);
const configOptions = new Set(["hookTimeout", "retry", "testTimeout"]);
const issue = /#\d+|https:\/\/github\.com\/\S+\/issues\/\d+/;

const timeoutMessage =
  "A timeout or retry for one test hides a wait that should follow an event. Remove it and await what the test waits for.";
const skipMessage = "Name the issue that tracks this test in a comment above it: `// #123 <why>`.";

function hasOption(node: ESTree.Node | undefined, names: Set<string>) {
  return (
    node?.type === "ObjectExpression" &&
    node.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        names.has(property.key.name),
    )
  );
}

function statementOf(node: ESTree.Node): ESTree.Node {
  let current = node;
  while (current.parent && !/(?:Statement|Declaration)$/.test(current.type)) {
    current = current.parent;
  }
  return current;
}

export const noTestTimeoutOrUnreasonedSkip = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow timeouts and retries for single tests, and ask an issue for each skipped test.",
    },
  },
  create(context) {
    if (!testFile.test(context.filename)) {
      return {};
    }
    return {
      CallExpression(node) {
        const { callee } = node;
        const second = node.arguments.at(1);
        const third = node.arguments.at(2);
        if (callee.type === "MemberExpression" && propertyName(callee) === "setConfig") {
          if (rootName(callee) === "vi" && hasOption(node.arguments[0], configOptions)) {
            context.report({ node, message: timeoutMessage });
          }
          return;
        }
        if (callee.type === "Identifier" && hooks.has(callee.name)) {
          if (second?.type === "Literal") {
            context.report({ node, message: timeoutMessage });
          }
          return;
        }
        if (
          testFunctions.has(rootName(callee) ?? "") &&
          (third?.type === "Literal" ||
            hasOption(second, timeoutOptions) ||
            hasOption(third, timeoutOptions))
        ) {
          context.report({ node, message: timeoutMessage });
        }
      },
      MemberExpression(node) {
        if (!skips.has(propertyName(node) ?? "") || !testFunctions.has(rootName(node) ?? "")) {
          return;
        }
        const comments = context.sourceCode.getCommentsBefore(statementOf(node));
        if (!comments.some((comment) => issue.test(comment.value))) {
          context.report({ node, message: skipMessage });
        }
      },
    };
  },
});
