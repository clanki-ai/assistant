import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** Reads the same Markdown as the web app. */
export function parseMarkdown(text: string): Root {
  return fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** The address when it is safe to open. The assistant can have it from a mail of a stranger. */
export function toSafeLink(address: string): string | null {
  const url = URL.parse(address);
  return url && SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
}

/** The text of a node without its markup. */
export function toPlainText(node: Nodes): string {
  if ("value" in node) {
    return node.value;
  }
  return "children" in node ? node.children.map((child) => toPlainText(child)).join("") : "";
}
