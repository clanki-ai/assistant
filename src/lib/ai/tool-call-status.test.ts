import { describe, expect, it } from "vitest";

import type { ChatToolCallPart } from "#/lib/ai/chat-tools.ts";
import { getToolCallDisplayStatus, getToolCallStatusLabel } from "#/lib/ai/tool-call-status.ts";

describe("getToolCallDisplayStatus", () => {
  it("reports a completed tool call as done", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-1",
      name: "list_entities",
      arguments: "{}",
      state: "complete",
    };

    expect(getToolCallDisplayStatus(part)).toBe("done");
  });

  it("reports a denied approval as denied even before completion", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-1",
      name: "create_entity",
      arguments: "{}",
      state: "approval-responded",
      approval: { id: "approval-1", needsApproval: true, approved: false },
    };

    expect(getToolCallDisplayStatus(part)).toBe("denied");
  });

  it("reports an approved-but-pending tool call as running", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-1",
      name: "create_entity",
      arguments: "{}",
      state: "approval-responded",
      approval: { id: "approval-1", needsApproval: true, approved: true },
    };

    expect(getToolCallDisplayStatus(part)).toBe("running");
  });

  it("reports an errored tool call as error", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-1",
      name: "list_entities",
      arguments: "{}",
      state: "error",
    };

    expect(getToolCallDisplayStatus(part)).toBe("error");
  });

  it("reports an in-flight tool call as running", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-1",
      name: "list_entities",
      arguments: "{}",
      state: "input-streaming",
    };

    expect(getToolCallDisplayStatus(part)).toBe("running");
  });
});

describe("getToolCallStatusLabel", () => {
  it("maps each status to a human label", () => {
    expect(getToolCallStatusLabel("done")).toBe("Done");
    expect(getToolCallStatusLabel("denied")).toBe("Denied");
    expect(getToolCallStatusLabel("error")).toBe("Failed");
    expect(getToolCallStatusLabel("running")).toBe("Running…");
  });
});
