import type { QuestionPart } from "@clanki/contracts/chats/questions";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { Chat, ChatMessage, ChatPart } from "@clanki/contracts/chats/types";

import { isApprovalVisible } from "./approvals.ts";
import { getCurrentStep, getStepsTaken, isRequest } from "./data/chats.ts";
import { getOfferedServer } from "./server-offer.ts";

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
  | { type: "question"; part: QuestionPart }
  | { type: "approval"; call: ToolCallPart }
  | { type: "server-offer"; offered: string; isLatest: boolean; isAnswering: boolean }
  | { type: "report"; report: TaskReport }
  | { type: "switch"; to: string }
  | { type: "current-step"; step: string }
  | { type: "steps-taken"; steps: ReadonlyArray<{ id: string; label: string }> }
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
  const step = getCurrentStep(message);
  if (step !== null) {
    add({ type: "current-step", step });
  }
  const steps = getStepsTaken(message);
  if (steps.length > 0) {
    add({ type: "steps-taken", steps });
  }
  if (role === "user" && status === "waiting") {
    add({ type: "waiting" });
  }
  if (status === "stopped") {
    const text = parentId === null ? "You stopped this answer." : "This answer was stopped.";
    add({ type: "stopped", text });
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
      return isApprovalVisible(part) ? { type: "approval", call: part } : null;
    }
  }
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
