import { describe, expect, it } from "vitest";

import type { ChatMessage } from "#/lib/ai/chat-options.ts";

import {
  formatToolLabel,
  getAssistantActivityPhase,
  getAssistantActivitySnapshot,
  getReasoningStatusLabel,
  getReasoningSummaryLabel,
  shouldShowAssistantActivity,
} from "#/lib/ai/chat-reasoning.ts";

function assistantMessage(parts: ChatMessage["parts"]): ChatMessage {
  return {
    id: "assistant-1",
    role: "assistant",
    parts,
  };
}

describe("chat-reasoning", () => {
  it("accumulates thinking parts and tracks active tools", () => {
    const snapshot = getAssistantActivitySnapshot(
      assistantMessage([
        { type: "thinking", content: "First thought" },
        { type: "thinking", content: "Second thought" },
        {
          type: "tool-call",
          id: "tool-1",
          name: "list_entities",
          arguments: "{}",
          state: "input-complete",
        },
        {
          type: "tool-call",
          id: "tool-0",
          name: "list_links",
          arguments: "{}",
          state: "complete",
        },
      ]),
    );

    expect(snapshot.thinkingContent).toBe("First thought\n\nSecond thought");
    expect(snapshot.activeToolCalls).toHaveLength(1);
    expect(snapshot.completedToolCalls).toHaveLength(1);
    expect(formatToolLabel("list_entities")).toBe("list entities");
  });

  it("shows planning while tools are active during a live turn", () => {
    const message = assistantMessage([
      { type: "thinking", content: "Need entity data" },
      {
        type: "tool-call",
        id: "tool-1",
        name: "list_entities",
        arguments: "{}",
        state: "approval-responded",
      },
    ]);
    const snapshot = getAssistantActivitySnapshot(message);

    expect(
      getAssistantActivityPhase({
        snapshot,
        isLiveTurn: true,
        status: "streaming",
      }),
    ).toBe("planning");
    expect(getReasoningStatusLabel("planning")).toBe("Planning next step…");
  });

  it("keeps reasoning visible for completed assistant turns", () => {
    const message = assistantMessage([
      { type: "thinking", content: "Done reasoning" },
      { type: "text", content: "Here is the answer." },
    ]);
    const snapshot = getAssistantActivitySnapshot(message);

    expect(
      shouldShowAssistantActivity({
        message,
        snapshot,
        isLiveTurn: false,
        status: "ready",
      }),
    ).toBe(true);
  });

  it("shows activity placeholder while waiting for the first assistant chunk", () => {
    const message = assistantMessage([]);

    expect(
      shouldShowAssistantActivity({
        message,
        snapshot: getAssistantActivitySnapshot(message),
        isLiveTurn: true,
        status: "submitted",
      }),
    ).toBe(true);
    expect(
      getAssistantActivityPhase({
        snapshot: getAssistantActivitySnapshot(message),
        isLiveTurn: true,
        status: "submitted",
      }),
    ).toBe("thinking");
  });

  it("formats collapsed summary labels for completed turns", () => {
    expect(
      getReasoningSummaryLabel(
        getAssistantActivitySnapshot(
          assistantMessage([{ type: "thinking", content: "Done reasoning" }]),
        ),
      ),
    ).toBe("Reasoned");

    expect(
      getReasoningSummaryLabel(
        getAssistantActivitySnapshot(
          assistantMessage([
            {
              type: "tool-call",
              id: "tool-1",
              name: "list_entities",
              arguments: "{}",
              state: "complete",
            },
          ]),
        ),
      ),
    ).toBe("1 tool call");

    expect(
      getReasoningSummaryLabel(
        getAssistantActivitySnapshot(
          assistantMessage([
            { type: "thinking", content: "Need data" },
            {
              type: "tool-call",
              id: "tool-1",
              name: "list_entities",
              arguments: "{}",
              state: "complete",
            },
            {
              type: "tool-call",
              id: "tool-2",
              name: "list_links",
              arguments: "{}",
              state: "complete",
            },
          ]),
        ),
      ),
    ).toBe("Reasoned, 2 tool calls");
  });
});
