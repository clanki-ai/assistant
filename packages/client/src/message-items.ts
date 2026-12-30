import type { AppIcon } from "@clanki/contracts/apps/icon";
import type { QuestionPart } from "@clanki/contracts/chats/questions";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { Chat, ChatMessage, ChatPart } from "@clanki/contracts/chats/types";

import { getCurrentStep, isRequest } from "./data/chats.ts";
import { getOfferedServer } from "./server-offer.ts";
import { parseToolApprovalDetails } from "./tool-approval/parse.ts";

export type SavedApp = {
  slug: string;
  /** Null when the AI gave none, such as for an app that keeps its own. */
  icon: AppIcon | null;
  /** Made in this answer. */
  isNew: boolean;
  isMaking: boolean;
};

/**
 * One thing that a message shows. Each app draws every type in a `switch` without a `default`, so that a
 * new type does not compile until each app draws it.
 */
export type MessageItem =
  | { type: "user-text"; text: string; isWaiting: boolean }
  | { type: "answer"; text: string }
  /** What the AI of the chat wrote to a background task. */
  | { type: "brief"; text: string }
  | { type: "image"; imageId: string }
  | { type: "file"; name: string }
  | { type: "question"; part: QuestionPart }
  /** It waits for the user. */
  | { type: "approval"; call: ToolCallPart }
  | { type: "app"; app: SavedApp }
  | { type: "server-offer"; offered: string; isLatest: boolean; isAnswering: boolean }
  | { type: "report"; report: TaskReport }
  | { type: "switch"; to: string }
  | { type: "current-step"; step: string }
  /** The user can still take the message back. */
  | { type: "waiting" }
  | { type: "stopped"; text: string }
  | { type: "failed"; error: NonNullable<ChatMessage["error"]> };

/** From top to bottom. Empty for a message that shows nothing. */
export function getMessageItems(
  { parentId }: Pick<Chat, "parentId">,
  message: ChatMessage,
  /** Whether no message comes after it. */
  isLatest: boolean,
): Array<{ key: string; item: MessageItem }> {
  const { role, status, error } = message;
  const items: Array<{ key: string; item: MessageItem }> = [];
  for (const [index, part] of message.parts.entries()) {
    // The thread shows what a task asks.
    const item = parentId !== null && isRequest(part) ? null : getPartItem(part, message, isLatest);
    if (item) {
      // Parts are only added at the end.
      items.push({ key: String(index), item });
    }
  }
  const add = (item: MessageItem) => items.push({ key: item.type, item });
  const apps = getSavedApps(message);
  // Below the answer, because that ends with what the user asked for.
  for (const app of apps) {
    items.push({ key: `app-${app.slug}`, item: { type: "app", app } });
  }
  const step = getCurrentStep(message);
  // The card of an app says so itself.
  if (step !== null && !apps.some(({ isMaking }) => isMaking)) {
    add({ type: "current-step", step });
  }
  if (role === "user" && status === "waiting") {
    add({ type: "waiting" });
  }
  if (status === "stopped") {
    add({ type: "stopped", text: "This answer was stopped." });
  }
  if (error) {
    add({ type: "failed", error });
  }
  return items;
}

function getPartItem(
  part: ChatPart,
  { role, status }: ChatMessage,
  isLatest: boolean,
): MessageItem | null {
  switch (part.type) {
    case "text":
      return part.text.trim() === "" ? null : getTextItem(part.text, role, status);
    case "reasoning":
      return null;
    case "image":
      return { type: "image", imageId: part.id };
    case "file":
      return { type: "file", name: part.name };
    case "question":
      return { type: "question", part };
    case "report":
      return { type: "report", report: part };
    case "switch":
      return { type: "switch", to: part.to };
    case "tool-call": {
      const offered = getOfferedServer(part);
      if (offered !== null) {
        return { type: "server-offer", offered, isLatest, isAnswering: status === "running" };
      }
      return part.state === "waiting" ? { type: "approval", call: part } : null;
    }
  }
}

/** One for each app, as its last call left it. Of other calls, the answer tells enough. */
function getSavedApps(message: ChatMessage): SavedApp[] {
  const apps = new Map<string, SavedApp>();
  for (const part of message.parts) {
    const details =
      part.type === "tool-call" ? parseToolApprovalDetails(part.name, part.input) : null;
    if (part.type !== "tool-call" || details?.kind !== "save_app") {
      continue;
    }
    const { name: slug, action, icon } = details.input;
    const isMaking = part.state === "ready" || part.state === "running";
    if (isMaking || part.state === "finished") {
      const before = apps.get(slug);
      apps.set(slug, {
        slug,
        icon: icon ?? before?.icon ?? null,
        isNew: action === "create" || before?.isNew === true,
        isMaking,
      });
    }
  }
  return [...apps.values()];
}

function getTextItem(
  text: string,
  role: ChatMessage["role"],
  status: ChatMessage["status"],
): MessageItem {
  switch (role) {
    case "user":
      return { type: "user-text", text, isWaiting: status === "waiting" };
    case "assistant":
      return { type: "answer", text };
    case "clanki":
      return { type: "brief", text };
  }
}
