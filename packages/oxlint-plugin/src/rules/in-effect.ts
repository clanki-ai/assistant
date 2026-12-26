import type { ESTree } from "vite-plus/lint/plugins";

import { rootName } from "./test-files.ts";

/** Whether this runs in Effect: somewhere in what a function of the `Effect` module is called with. */
export function isInEffect(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && rootName(current.callee) === "Effect") {
      return true;
    }
  }
  return false;
}
