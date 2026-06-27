import { describe, expect, it } from "vitest";

import type { ChatMessage } from "#/lib/ai/chat-options.ts";
import type { ApprovalToolCallPart, ChatToolCallPart } from "#/lib/ai/chat-tools.ts";

function createEntityApprovalPart(): ApprovalToolCallPart {
  return {
    type: "tool-call",
    id: "tool-approval",
    name: "create_entity",
    arguments: '{"name":"task"}',
    input: {
      name: "task",
      columns: [{ name: "title", type: "text", required: true }],
    },
    state: "approval-requested",
    approval: {
      id: "approval-1",
      needsApproval: true,
    },
  };
}

function createAutomationApprovalPart(): ApprovalToolCallPart {
  return {
    type: "tool-call",
    id: "tool-approval",
    name: "create_automation",
    arguments: "{}",
    input: {
      name: "classify email",
      enabled: true,
      definition: {
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [{ key: "classify", type: "run_agent", prompt: "Extract labels" }],
      },
    },
    state: "approval-requested",
    approval: {
      id: "approval-1",
      needsApproval: true,
    },
  };
}

function getListRowsEntity(part: ChatToolCallPart) {
  if (part.name !== "list_rows") {
    throw new Error("Expected list_rows tool call");
  }

  return part.input?.entity;
}

function getListRowsLimit(part: ChatToolCallPart) {
  if (part.name !== "list_rows") {
    throw new Error("Expected list_rows tool call");
  }

  return part.input?.limit;
}

describe("chat tool typing", () => {
  it("types create_entity approval input from the tool name", () => {
    const part = createEntityApprovalPart();
    if (part.name !== "create_entity") {
      throw new Error("Expected create_entity tool call");
    }

    expect(part.input?.name).toBe("task");
    expect(part.input?.columns?.[0]?.type).toBe("text");
  });

  it("types create_automation approval input from the tool name", () => {
    const part = createAutomationApprovalPart();
    if (part.name !== "create_automation") {
      throw new Error("Expected create_automation tool call");
    }

    expect(part.input?.definition.trigger.entity).toBe("email");
    expect(part.input?.definition.steps[0]?.type).toBe("run_agent");
  });

  it("types list_rows input on tool-call parts", () => {
    const part: ChatToolCallPart = {
      type: "tool-call",
      id: "tool-read",
      name: "list_rows",
      arguments: '{"entity":"task"}',
      input: { entity: "task", limit: 10 },
      state: "input-complete",
    };

    expect(getListRowsEntity(part)).toBe("task");
    expect(getListRowsLimit(part)).toBe(10);
  });

  it("accepts assistant messages with ontology tool-call parts", () => {
    const message: ChatMessage = {
      id: "assistant-1",
      role: "assistant",
      parts: [
        {
          type: "tool-call",
          id: "tool-1",
          name: "list_entities",
          arguments: "{}",
          state: "input-complete",
        },
      ],
    };

    expect(message.parts[0]?.type).toBe("tool-call");
  });
});
