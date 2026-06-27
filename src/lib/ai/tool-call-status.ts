import type { ChatToolCallPart } from "#/lib/ai/chat-tools.ts";

export type ToolCallDisplayStatus = "running" | "denied" | "error" | "done";

/**
 * Derives the status shown for a finished or in-flight tool call in the
 * message history. Approval-requested calls are handled separately by
 * `ToolApprovalCard`; everything else is summarized here.
 */
export function getToolCallDisplayStatus(part: ChatToolCallPart): ToolCallDisplayStatus {
  if (part.state === "error") {
    return "error";
  }

  if (part.approval?.approved === false) {
    return "denied";
  }

  if (part.state === "complete") {
    return "done";
  }

  return "running";
}

const statusLabels: Record<ToolCallDisplayStatus, string> = {
  running: "Running…",
  denied: "Denied",
  error: "Failed",
  done: "Done",
};

export function getToolCallStatusLabel(status: ToolCallDisplayStatus): string {
  return statusLabels[status];
}
