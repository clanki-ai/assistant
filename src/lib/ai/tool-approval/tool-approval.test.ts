import { describe, expect, it } from "vitest";

import {
  getToolApprovalDescription,
  getToolApprovalTitle,
  parseToolApprovalDetails,
} from "./index.ts";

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
