import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** Text between empty lines. Some Markdown takes ever longer to read, the longer this is. */
const MAX_BLOCK_LENGTH = 10_000;
const MAX_LENGTH = 200_000;
/** Of brackets, and of quotes and lists at the start of one line. */
const MAX_NESTING = 20;
/** Of what is on the screen. iOS crashes on views that are many hundreds deep. */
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

/**
 * Reads the same Markdown as the web app. The assistant can repeat a mail of a stranger, so text that
 * would keep the phone busy or crash the app stays as it is.
 */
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

/** The addresses of links like `[text][name]`, by name. */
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
