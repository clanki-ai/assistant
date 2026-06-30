import { describe, expect, it } from "vitest";

import {
  createEntitySchema,
  entityRecordSchema,
  linkRecordSchema,
  rowRecordSchema,
  updateEntitySchema,
} from "./types.ts";

describe("entityRecordSchema", () => {
  it("parses API entity payloads with coerced dates and column defaults", () => {
    const result = entityRecordSchema.parse({
      id: 1,
      name: "person",
      managedBy: null,
      contractVersion: null,
      createdAt: "2026-01-15T12:00:00.000Z",
      columns: [{ name: "email", type: "text" }],
    });

    expect(result.createdAt).toBeInstanceOf(Date);
    expect(result.columns).toEqual([{ name: "email", type: "text", required: false }]);
  });
});

describe("linkRecordSchema", () => {
  it("parses link records with nullable entity names", () => {
    const result = linkRecordSchema.parse({
      id: 2,
      source: "company",
      target: "person",
      linkName: "employees",
      columnName: "company_id",
      createdAt: "2026-01-15T12:00:00.000Z",
    });

    expect(result.target).toBe("person");
    expect(result.createdAt).toBeInstanceOf(Date);
  });
});

describe("rowRecordSchema", () => {
  it("parses dynamic row payloads with a required id", () => {
    const result = rowRecordSchema.parse({
      id: 42,
      name: "Ada",
      active: true,
      score: 10,
      note: null,
    });

    expect(result).toEqual({
      id: 42,
      name: "Ada",
      active: true,
      score: 10,
      note: null,
    });
  });
});

describe("createEntitySchema", () => {
  it("rejects integration-reserved entity names", () => {
    const result = createEntitySchema.safeParse({
      name: "email",
      columns: [],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Entity name is reserved for integrations");
  });

  it("accepts non-reserved entity names", () => {
    const result = createEntitySchema.safeParse({
      name: "company",
      columns: [{ name: "name", type: "text" }],
    });

    expect(result.success).toBe(true);
  });
});

describe("updateEntitySchema", () => {
  it("accepts valid addColumns payloads", () => {
    const result = updateEntitySchema.parse({
      name: "person",
      addColumns: [{ name: "age", type: "integer" }],
    });

    expect(result).toEqual({
      name: "person",
      addColumns: [{ name: "age", type: "integer", required: false }],
    });
  });

  it("rejects unknown fields", () => {
    const result = updateEntitySchema.safeParse({
      name: "person",
      removeColumns: ["email"],
    });

    expect(result.success).toBe(false);
  });

  it("requires addColumns", () => {
    const result = updateEntitySchema.safeParse({
      name: "person",
    });

    expect(result.success).toBe(false);
  });
});
