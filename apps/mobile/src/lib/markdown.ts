import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** Some Markdown takes ever longer to read, the longer a block is. */
const MAX_BLOCK_LENGTH = 10_000;
const MAX_LENGTH = 200_000;
const MAX_NESTING = 20;
/** iOS crashes on views that are many hundreds deep. */
const MAX_DEPTH = 50;

const LINE_START = /^(?:[\t ]*(?:[*+>-]|\d+[).]))*/gm;
const LINE_MARKER = /[*+>-]|\d+[).]/g;

function isTooNested(block: string): boolean {
  let open = 0;
  for (const bracket of block.match(/[[\]]/g) ?? []) {
    open = bracket === "[" ? open + 1 : Math.max(0, open - 1);
    if (open > MAX_NESTING) {
      return true;
    }
  }
  return (block.match(LINE_START) ?? []).some(
    (start) => (start.match(LINE_MARKER)?.length ?? 0) > MAX_NESTING,
  );
}

function isTooDeep(root: Root): boolean {
  let level: Nodes[] = [root];
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    level = level.flatMap((node) => ("children" in node ? node.children : []));
    if (level.length === 0) {
      return false;
    }
  }
  return true;
}

const plainText = (value: string): Root => ({
  type: "root",
  children: [{ type: "paragraph", children: [{ type: "text", value }] }],
});

/** A stranger can have written the text, which must not freeze or crash the app. */
export function parseMarkdown(text: string): Root {
  if (
    text.length > MAX_LENGTH ||
    text.split(/\n\s*\n/).some((block) => block.length > MAX_BLOCK_LENGTH || isTooNested(block))
  ) {
    return plainText(text);
  }
  const root = fromMarkdown(text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  return isTooDeep(root) ? plainText(text) : root;
}

export function findDefinitions(node: Nodes, found = new Map<string, string>()) {
  if (node.type === "definition" && !found.has(node.identifier)) {
    found.set(node.identifier, node.url);
  }
  if ("children" in node) {
    for (const child of node.children) {
      findDefinitions(child, found);
    }
  }
  return found;
}

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** The address can come from a stranger. */
export function toSafeLink(address: string): string | null {
  const url = URL.parse(address);
  return url && SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
}

export function toPlainText(node: Nodes): string {
  if ("value" in node) {
    return node.value;
  }
  return "children" in node ? node.children.map((child) => toPlainText(child)).join("") : "";
}
