import { describe, expect, it } from "vitest";

import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import {
  getToolApprovalDescription,
  getToolApprovalTitle,
  parseToolApprovalDetails,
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

describe("parseToolApprovalDetails", () => {
  it("parses create_entity input", () => {
    const details = parseToolApprovalDetails("create_entity", {
      name: "project",
      columns: [
        { name: "title", type: "text", required: true },
        { name: "budget", type: "real", required: false },
      ],
    });

    expect(details).toEqual({
      kind: "create_entity",
      name: "project",
      columns: [
        { name: "title", type: "text", required: true },
        { name: "budget", type: "real", required: false },
      ],
    });
  });

  it("parses modify_entity input", () => {
    const details = parseToolApprovalDetails("modify_entity", {
      name: "project",
      addColumns: [{ name: "status", type: "text" }],
    });

    expect(details).toEqual({
      kind: "modify_entity",
      name: "project",
      addColumns: [{ name: "status", type: "text", required: false }],
      setColumnDescriptions: [],
    });
  });

  it("parses modify_entity input with descriptions", () => {
    const details = parseToolApprovalDetails("modify_entity", {
      name: "project",
      description: "Tracks delivery projects",
      setColumnDescriptions: [{ name: "status", description: "Current lifecycle status" }],
    });

    expect(details).toEqual({
      kind: "modify_entity",
      name: "project",
      description: "Tracks delivery projects",
      addColumns: [],
      setColumnDescriptions: [{ name: "status", description: "Current lifecycle status" }],
    });
  });

  it("parses create_link input", () => {
    const details = parseToolApprovalDetails("create_link", {
      source: "task",
      target: "project",
      linkName: "sender",
      required: true,
    });

    expect(details).toEqual({
      kind: "create_link",
      source: "task",
      target: "project",
      linkName: "sender",
      columnName: "sender_id",
      required: true,
    });
  });

  it("falls back when input is invalid", () => {
    expect(parseToolApprovalDetails("create_entity", { name: "Bad-Name" })).toEqual({
      kind: "fallback",
    });
  });

  it("parses create_automation input", () => {
    const details = parseToolApprovalDetails("create_automation", {
      name: "classify email",
      enabled: true,
      definition: {
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [
          {
            key: "classify",
            type: "run_agent",
            prompt: "Extract labels",
            outputSchema: { type: "object", properties: { label: { type: "string" } } },
          },
        ],
      },
    });

    expect(details.kind).toBe("create_automation");
    if (details.kind !== "create_automation") {
      throw new Error("Expected create_automation details");
    }

    expect(details.triggerEntity).toBe("email");
    expect(details.stepCount).toBe(1);
  });
});

describe("getToolApprovalTitle", () => {
  it("uses entity name for create_entity", () => {
    const details = parseToolApprovalDetails("create_entity", {
      name: "project",
      columns: [],
    });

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
    const details = parseToolApprovalDetails("create_entity", {
      name: "project",
      columns: [],
    });

    expect(getToolApprovalDescription(details)).toBe(
      "Registers a new ontology table with an auto-generated id column.",
    );
  });

  it("describes create_link with derived column name", () => {
    const details = parseToolApprovalDetails("create_link", {
      source: "email",
      target: "person",
      linkName: "sender",
      required: false,
    });

    expect(getToolApprovalDescription(details)).toBe(
      "Adds a foreign-key column “sender_id” pointing to “person”.",
    );
  });
});
