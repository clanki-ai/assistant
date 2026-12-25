import { describe, expect, it } from "vite-plus/test";

import { createEntitySchema, updateEntitySchema } from "./types.ts";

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

    expect(result).toStrictEqual({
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
