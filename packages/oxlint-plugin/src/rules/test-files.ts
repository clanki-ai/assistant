import type { ESTree } from "vite-plus/lint/plugins";

export const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** The name a call starts from: `it` for `it.skip.each(cases)(…)`. */
export function rootName(node: ESTree.Node): string | undefined {
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "MemberExpression":
      return rootName(node.object);
    case "CallExpression":
      return rootName(node.callee);
    default:
      return undefined;
  }
}

export function propertyName(node: ESTree.MemberExpression): string | undefined {
  if (node.property.type === "Identifier") {
    return node.property.name;
  }
  return node.property.type === "Literal" && typeof node.property.value === "string"
    ? node.property.value
    : undefined;
}
