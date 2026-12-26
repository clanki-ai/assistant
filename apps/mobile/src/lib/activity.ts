import type { ChatMessage, ToolCallPart } from "@clanki/contracts/chats/types";

export type AssistantActivity = { label: string; thinking: string; toolCalls: ToolCallPart[] };

export const TOOL_STATE_LABELS: Record<ToolCallPart["state"], string | null> = {
  waiting: "waiting for your approval",
  ready: "running",
  running: "running",
  finished: null,
  failed: "failed",
  denied: "declined",
  cancelled: "cancelled",
};

export const formatToolLabel = (name: string) => name.replaceAll("_", " ");

/** What the assistant did or does besides writing. Null when there is nothing to show. */
export function getAssistantActivity({
  role,
  status,
  parts,
}: ChatMessage): AssistantActivity | null {
  const thinking = parts
    .flatMap((part) => (part.type === "reasoning" ? part.text.trim() || [] : []))
    .join("\n\n");
  const toolCalls = parts.filter((part) => part.type === "tool-call");
  const isRunning = status === "running";
  if (role !== "assistant" || (!isRunning && !thinking && toolCalls.length === 0)) {
    return null;
  }
  if (toolCalls.some(({ state }) => state === "waiting")) {
    return { label: "Waiting for your approval", thinking, toolCalls };
  }
  // The answer itself shows that the assistant is writing.
  const isWriting = parts.at(-1)?.type === "text";
  return { label: isRunning && !isWriting ? "Thinking…" : "Reasoning", thinking, toolCalls };
}
