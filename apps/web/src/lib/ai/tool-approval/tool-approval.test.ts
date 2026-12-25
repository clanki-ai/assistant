import { describe, expect, it } from "vite-plus/test";

import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import {
  getToolApprovalDescription,
  getToolApprovalTitle,
  toolApprovalDetailsFromPart,
} from "./index.ts";

function createEntityApprovalPart(
  input: NonNullable<Extract<ApprovalToolCallPart, { name: "create_entity" }>["input"]>,
): ApprovalToolCallPart {
  return {
    type: "tool-call",
    id: "tool-approval",
    name: "create_entity",
    arguments: JSON.stringify(input),
    input,
    state: "approval-requested",
    approval: {
      id: "approval-1",
      needsApproval: true,
    },
  };
}

describe("toolApprovalDetailsFromPart", () => {
  it("maps typed create_entity input without re-parsing", () => {
    const part = createEntityApprovalPart({
      name: "project",
      columns: [{ name: "title", type: "text", required: true }],
    });

    expect(toolApprovalDetailsFromPart(part)).toEqual({
      kind: "create_entity",
      name: "project",
      columns: [{ name: "title", type: "text", required: true }],
    });
  });

  it("defaults columns to optional for modify_entity", () => {
    const part: ApprovalToolCallPart = {
      type: "tool-call",
      id: "tool-approval",
      name: "modify_entity",
      arguments: "{}",
      input: { name: "project", addColumns: [{ name: "status", type: "text" }] },
      state: "approval-requested",
      approval: { id: "approval-1", needsApproval: true },
    };

    expect(toolApprovalDetailsFromPart(part)).toEqual({
      kind: "modify_entity",
      name: "project",
      addColumns: [{ name: "status", type: "text", required: false }],
    });
  });

  it("maps typed create_automation input", () => {
    const part: ApprovalToolCallPart = {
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

    const details = toolApprovalDetailsFromPart(part);
    expect(details.kind).toBe("create_automation");
    if (details.kind !== "create_automation") {
      throw new Error("Expected create_automation details");
    }

    expect(details.name).toBe("classify email");
    expect(details.triggerEntity).toBe("email");
    expect(details.stepCount).toBe(1);
  });
});

describe("getToolApprovalTitle", () => {
  it("uses entity name for create_entity", () => {
    const details = toolApprovalDetailsFromPart(
      createEntityApprovalPart({ name: "project", columns: [] }),
    );

    expect(getToolApprovalTitle("create_entity", details)).toBe("Create entity “project”?");
  });

  it("falls back to generic title", () => {
    expect(getToolApprovalTitle("create_entity", { kind: "fallback" })).toBe(
      "Approve create entity?",
    );
  });
});

describe("getToolApprovalDescription", () => {
  it("describes create_entity changes", () => {
    const details = toolApprovalDetailsFromPart(
      createEntityApprovalPart({ name: "project", columns: [] }),
    );

    expect(getToolApprovalDescription(details)).toBe(
      "Registers a new ontology table with an auto-generated id column.",
    );
  });

  it("describes create_link with derived column name", () => {
    const details = toolApprovalDetailsFromPart({
      type: "tool-call",
      id: "tool-approval",
      name: "create_link",
      arguments: "{}",
      input: { source: "email", target: "person", linkName: "sender", required: false },
      state: "approval-requested",
      approval: { id: "approval-1", needsApproval: true },
    });

    expect(getToolApprovalDescription(details)).toBe(
      "Adds a foreign-key column “sender_id” pointing to “person”.",
    );
  });
});
