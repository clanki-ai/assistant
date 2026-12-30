import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

import type { ChatPart } from "@clanki/contracts/chats/types";

/** More than a phone shows. Some Markdown takes ever longer to read, the longer it is. */
const MAX_LENGTH = 2000;

function toPlainText(node: Nodes): string {
  switch (node.type) {
    case "root":
    case "blockquote":
    case "list":
    case "table":
      return joinChildren(node.children, "\n");
    case "listItem":
      return `• ${joinChildren(node.children, "\n")}`;
    case "tableRow":
      return joinChildren(node.children, " · ");
    case "break":
      return "\n";
    case "image":
      return node.alt ?? "";
    case "html":
      return "";
    default:
      return "value" in node
        ? node.value
        : "children" in node
          ? joinChildren(node.children, "")
          : "";
  }
}

const joinChildren = (children: readonly Nodes[], separator: string) =>
  children
    .map((child) => toPlainText(child))
    .filter((text) => text !== "")
    .join(separator);

/**
 * The last text of an answer, for a notification, which cannot show Markdown. What the assistant
 * wrote before its last step is mostly about what it was going to do.
 */
export function previewAnswer(parts: readonly ChatPart[]): string {
  const last = parts.findLast((part) => part.type === "text" && part.text.trim() !== "");
  if (last?.type !== "text") {
    return "";
  }
  const markdown = fromMarkdown(last.text.trim().slice(0, MAX_LENGTH), {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  return toPlainText(markdown).trim();
}
