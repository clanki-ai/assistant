import type { ChatClientState, ToolCallState } from "@tanstack/ai-client";

import type { ChatMessage } from "#/lib/ai/chat-options.ts";

export type AssistantToolCallSummary = {
  id: string;
  name: string;
  state: ToolCallState;
};

export type AssistantActivitySnapshot = {
  thinkingContent: string;
  toolCalls: Array<AssistantToolCallSummary>;
  activeToolCalls: Array<AssistantToolCallSummary>;
  completedToolCalls: Array<AssistantToolCallSummary>;
  hasThinking: boolean;
  hasActiveTools: boolean;
  hasToolActivity: boolean;
};

export type AssistantActivityPhase = "idle" | "thinking" | "planning" | "complete";

export function formatToolLabel(name: string) {
  return name.replaceAll("_", " ");
}

export function isActiveToolCallState(state: ToolCallState) {
  return state !== "complete";
}

export function getAssistantActivitySnapshot(message: ChatMessage): AssistantActivitySnapshot {
  const thinkingContent = message.parts
    .filter((part) => part.type === "thinking")
    .map((part) => part.content.trim())
    .filter((content) => content.length > 0)
    .join("\n\n");

  const toolCalls = message.parts
    .filter((part) => part.type === "tool-call")
    .map((part) => ({
      id: part.id,
      name: part.name,
      state: part.state,
    }));

  const activeToolCalls = toolCalls.filter((toolCall) => isActiveToolCallState(toolCall.state));
  const completedToolCalls = toolCalls.filter((toolCall) => toolCall.state === "complete");

  return {
    thinkingContent,
    toolCalls,
    activeToolCalls,
    completedToolCalls,
    hasThinking: thinkingContent.length > 0,
    hasActiveTools: activeToolCalls.length > 0,
    hasToolActivity: toolCalls.length > 0,
  };
}

export function getAssistantActivityPhase(args: {
  snapshot: AssistantActivitySnapshot;
  isLiveTurn: boolean;
  status: ChatClientState;
}): AssistantActivityPhase {
  const { snapshot, isLiveTurn, status } = args;

  if (!isLiveTurn) {
    return snapshot.hasThinking || snapshot.hasToolActivity ? "complete" : "idle";
  }

  if (status === "submitted") {
    return "thinking";
  }

  if (status !== "streaming") {
    return "idle";
  }

  if (snapshot.hasActiveTools) {
    return "planning";
  }

  if (snapshot.hasThinking || !snapshot.hasToolActivity) {
    return "thinking";
  }

  return "idle";
}

export function shouldShowAssistantActivity(args: {
  message: ChatMessage;
  snapshot: AssistantActivitySnapshot;
  isLiveTurn: boolean;
  status: ChatClientState;
}) {
  const { message, snapshot, isLiveTurn, status } = args;

  if (message.role !== "assistant") {
    return false;
  }

  if (snapshot.hasThinking || snapshot.hasToolActivity) {
    return true;
  }

  if (!isLiveTurn) {
    return false;
  }

  return status === "submitted" || status === "streaming";
}

export function getReasoningStatusLabel(phase: AssistantActivityPhase) {
  switch (phase) {
    case "thinking":
      return "Thinking…";
    case "planning":
      return "Planning next step…";
    case "complete":
      return "Reasoning";
    default:
      return "Reasoning";
  }
}

export function getReasoningSummaryLabel(snapshot: AssistantActivitySnapshot) {
  const parts: string[] = [];

  if (snapshot.hasThinking) {
    parts.push("Reasoned");
  }

  const toolCount = snapshot.toolCalls.length;
  if (toolCount > 0) {
    parts.push(toolCount === 1 ? "1 tool call" : `${toolCount} tool calls`);
  }

  if (parts.length === 0) {
    return "Reasoned";
  }

  return parts.join(", ");
}
