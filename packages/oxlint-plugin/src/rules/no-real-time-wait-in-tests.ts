import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { testFile } from "./test-files.ts";

// `setImmediate` only lets other work go first, and waits for no time.
const timers = new Set(["setTimeout", "setInterval"]);
const functions = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

const message =
  "A test that waits for real time is slow, and flaky under load. Await the promise or event that marks what it waits for, or use `vi.useFakeTimers()`.";

/** `new Promise((resolve) => setTimeout(resolve, 10))`, where the timer is the wait. */
function isInPromiseExecutor(node: ESTree.Node) {
  for (let current = node.parent; current; current = current.parent) {
    if (functions.has(current.type)) {
      const { parent } = current;
      return (
        parent?.type === "NewExpression" &&
        parent.callee.type === "Identifier" &&
        parent.callee.name === "Promise"
      );
    }
  }
  return false;
}

export const noRealTimeWaitInTests = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow waiting for real time in tests." },
  },
  create(context) {
    if (!testFile.test(context.filename)) {
      return {};
    }
    const promiseTimers = new Set<string>();
    return {
      ImportDeclaration(node) {
        if (node.source.value !== "node:timers/promises") {
          return;
        }
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier") {
            const { imported } = specifier;
            if (imported.type === "Identifier" && timers.has(imported.name)) {
              promiseTimers.add(specifier.local.name);
            }
          }
        }
      },
      CallExpression(node) {
        const { callee } = node;
        if (callee.type !== "Identifier") {
          return;
        }
        const isTimerInPromise = timers.has(callee.name) && isInPromiseExecutor(node);
        if (promiseTimers.has(callee.name) || isTimerInPromise) {
          context.report({ node: callee, message });
        }
      },
    };
  },
});
