import type { ChatMessage, ToolCallPart } from "@clanki/contracts/chats/types";

type AssistantActivityPhase = "idle" | "thinking" | "planning" | "complete";

export type AssistantActivity = {
  thinking: string;
  toolCalls: ToolCallPart[];
  phase: AssistantActivityPhase;
};

export function formatToolLabel(name: string) {
  return name.replaceAll("_", " ");
}

export function isActiveToolCall({ state }: ToolCallPart) {
  return state === "waiting" || state === "ready" || state === "running";
}

/** What the assistant did or does besides writing. Null when there is nothing to show. */
export function getAssistantActivity(message: ChatMessage): AssistantActivity | null {
  if (message.role !== "assistant") {
    return null;
  }
  const thinking = message.parts
    .flatMap((part) => (part.type === "reasoning" ? part.text.trim() || [] : []))
    .join("\n\n");
  const toolCalls = message.parts.filter((part) => part.type === "tool-call");
  const hasActivity = thinking.length > 0 || toolCalls.length > 0;

  if (message.status !== "running") {
    return hasActivity ? { thinking, toolCalls, phase: "complete" } : null;
  }
  if (toolCalls.some((part) => isActiveToolCall(part))) {
    return { thinking, toolCalls, phase: "planning" };
  }
  return { thinking, toolCalls, phase: thinking || toolCalls.length === 0 ? "thinking" : "idle" };
}

export function getActivityLabel(phase: AssistantActivityPhase) {
  switch (phase) {
    case "thinking":
      return "Thinking…";
    case "planning":
      return "Planning next step…";
    default:
      return "Reasoning";
  }
}
