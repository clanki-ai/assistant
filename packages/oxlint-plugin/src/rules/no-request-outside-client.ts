import { join } from "node:path";

import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { destinationOf, source } from "./package-boundaries.ts";
import { testFile } from "./test-files.ts";

/** The shared client itself, and the event stream of a chat, which it cannot read. */
const allowedFiles = new Set(
  ["lib/api/client.ts", "components/chat/use-chat.ts"].map((file) => join(source, file)),
);
const browserEntry = join(source, "client.tsx");

const requestCall = /^(?:(?:globalThis|self|window)\.)?(?:fetch|navigator\.sendBeacon)$/;
const requestClass = /^(?:(?:globalThis|self|window)\.)?(?:EventSource|WebSocket|XMLHttpRequest)$/;

function runsInBrowser(file: string) {
  return destinationOf(file) === "web" || file === browserEntry;
}

/** The shared client checks every response and explains every failure in the same way. */
export const noRequestOutsideClient = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Allow requests from browser code only through the shared client." },
  },
  create(context) {
    const { filename } = context;
    if (!runsInBrowser(filename) || allowedFiles.has(filename) || testFile.test(filename)) {
      return {};
    }

    function check(node: ESTree.CallExpression | ESTree.NewExpression, request: RegExp) {
      if (request.test(context.sourceCode.getText(node.callee))) {
        context.report({
          node,
          message:
            "Make requests through `lib/api/client.ts`, which checks the response and explains failures to the user.",
        });
      }
    }

    return {
      CallExpression: (node) => check(node, requestCall),
      NewExpression: (node) => check(node, requestClass),
    };
  },
});
