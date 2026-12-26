import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { propertyName, testFile } from "./test-files.ts";

const clockCalls = new Set([
  "Date.now",
  "performance.now",
  "process.hrtime",
  "process.hrtime.bigint",
]);
const viMocks = new Set(["fn", "mock", "setSystemTime", "spyOn"]);
const mockMethods = new Set([
  "mockImplementation",
  "mockImplementationOnce",
  "mockResolvedValue",
  "mockResolvedValueOnce",
  "mockReturnValue",
  "mockReturnValueOnce",
]);

const message =
  "A test that reads the clock depends on when and how fast it runs. Use a fixed date, or `vi.useFakeTimers()` and `vi.setSystemTime()`.";

function path(node: ESTree.Node): string | undefined {
  if (node.type === "Identifier") {
    return node.name;
  }
  if (node.type !== "MemberExpression") {
    return undefined;
  }
  const object = path(node.object);
  const property = propertyName(node);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

function isMock(callee: ESTree.Node) {
  if (callee.type !== "MemberExpression") {
    return false;
  }
  const property = propertyName(callee) ?? "";
  return (
    mockMethods.has(property) ||
    (viMocks.has(property) && callee.object.type === "Identifier" && callee.object.name === "vi")
  );
}

/** A reading that moves fake time or feeds a mock does not measure the run. */
function feedsMock(node: ESTree.Node) {
  let child: ESTree.Node = node;
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && current.callee !== child && isMock(current.callee)) {
      return true;
    }
    child = current;
  }
  return false;
}

export const noWallClockInTests = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow reading the clock in tests." },
  },
  create(context) {
    if (!testFile.test(context.filename)) {
      return {};
    }
    return {
      CallExpression(node) {
        if (clockCalls.has(path(node.callee) ?? "") && !feedsMock(node)) {
          context.report({ node, message });
        }
      },
      NewExpression(node) {
        if (
          node.arguments.length === 0 &&
          node.callee.type === "Identifier" &&
          node.callee.name === "Date" &&
          !feedsMock(node)
        ) {
          context.report({ node, message });
        }
      },
    };
  },
});
