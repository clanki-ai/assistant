import type { ESTree } from "vite-plus/lint/plugins";

import { rootName } from "./test-files.ts";

export function isInEffect(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && rootName(current.callee) === "Effect") {
      return true;
    }
  }
  return false;
}
