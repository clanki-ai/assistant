import { describe, expect, it } from "vitest";

import { DESCRIPTION_MAX_LENGTH, createEntitySchema, updateEntitySchema } from "./types.ts";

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

  it("accepts entity and column descriptions", () => {
    const result = createEntitySchema.parse({
      name: "company",
      description: "  An organization we sell to  ",
      columns: [{ name: "name", type: "text", description: "Legal company name" }],
    });

    expect(result.description).toBe("An organization we sell to");
    expect(result.columns[0]?.description).toBe("Legal company name");
  });

  it("rejects descriptions over the max length", () => {
    const result = createEntitySchema.safeParse({
      name: "company",
      description: "x".repeat(DESCRIPTION_MAX_LENGTH + 1),
      columns: [],
    });

    expect(result.success).toBe(false);
  });

  it("rejects blank column descriptions", () => {
    const result = createEntitySchema.safeParse({
      name: "company",
      columns: [{ name: "name", type: "text", description: "   " }],
    });

    expect(result.success).toBe(false);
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

  it("requires at least one change", () => {
    const result = updateEntitySchema.safeParse({
      name: "person",
    });

    expect(result.success).toBe(false);
  });

  it("accepts a description-only update", () => {
    const result = updateEntitySchema.parse({
      name: "person",
      description: "A human contact",
    });

    expect(result).toEqual({ name: "person", description: "A human contact" });
  });

  it("accepts clearing the description with null", () => {
    const result = updateEntitySchema.parse({
      name: "person",
      description: null,
    });

    expect(result).toEqual({ name: "person", description: null });
  });

  it("accepts setColumnDescriptions entries", () => {
    const result = updateEntitySchema.parse({
      name: "person",
      setColumnDescriptions: [
        { name: "email", description: "Primary email address" },
        { name: "age", description: null },
      ],
    });

    expect(result).toEqual({
      name: "person",
      setColumnDescriptions: [
        { name: "email", description: "Primary email address" },
        { name: "age", description: null },
      ],
    });
  });
});
