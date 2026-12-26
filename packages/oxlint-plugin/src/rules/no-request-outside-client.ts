import { join, sep } from "node:path";

import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { testFile } from "./test-files.ts";

const webSource = join(import.meta.dirname, "../../../../apps/web/src");
const mobileFolder = join(import.meta.dirname, "../../../../apps/mobile");

/** The shared client itself, and the event stream of a chat, which it cannot read. */
const allowedFiles = new Set([
  ...["lib/api/client.ts", "components/chat/use-chat.ts"].map((file) => join(webSource, file)),
  join(mobileFolder, "src/lib/api/client.ts"),
]);

const requestCall = /^(?:(?:globalThis|self|window)\.)?(?:fetch|navigator\.sendBeacon)$/;
const requestClass = /^(?:(?:globalThis|self|window)\.)?(?:EventSource|WebSocket|XMLHttpRequest)$/;

function runsForUser(file: string) {
  return [webSource, mobileFolder].some((folder) => file.startsWith(folder + sep));
}

/** The shared client checks every response and explains every failure in the same way. */
export const noRequestOutsideClient = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Allow requests from the web and phone app only through the shared client.",
    },
  },
  create(context) {
    const { filename } = context;
    if (!runsForUser(filename) || allowedFiles.has(filename) || testFile.test(filename)) {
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
