import { describe, expect, it } from "vitest";

import { updateEntitySchema } from "./types.ts";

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
