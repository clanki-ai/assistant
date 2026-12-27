import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { testFile } from "./test-files.ts";

const clockCalls = new Set([
  "Date.now",
  "performance.now",
  "process.hrtime",
  "process.hrtime.bigint",
]);

const message =
  "A test that reads the clock depends on when and how fast it runs. Use a fixed date, or `vi.useFakeTimers()` and `vi.setSystemTime()`.";

export const noWallClockInTests = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow reading the clock in tests." },
  },
  create(context) {
    if (!testFile.test(context.filename)) {
      return {};
    }
    /** A reading that moves fake time does not measure the run. */
    function movesFakeTime(node: ESTree.Node) {
      for (let current = node.parent; current; current = current.parent) {
        if (
          current.type === "CallExpression" &&
          context.sourceCode.getText(current.callee) === "vi.setSystemTime"
        ) {
          return true;
        }
      }
      return false;
    }

    return {
      CallExpression(node) {
        if (clockCalls.has(context.sourceCode.getText(node.callee)) && !movesFakeTime(node)) {
          context.report({ node, message });
        }
      },
      NewExpression(node) {
        if (
          node.arguments.length === 0 &&
          node.callee.type === "Identifier" &&
          node.callee.name === "Date" &&
          !movesFakeTime(node)
        ) {
          context.report({ node, message });
        }
      },
    };
  },
});
