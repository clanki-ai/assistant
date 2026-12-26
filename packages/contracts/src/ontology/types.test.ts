import { expect, it } from "vite-plus/test";

import { createEntitySchema, updateEntitySchema } from "./types.ts";

it("rejects integration-reserved entity names", () => {
  const result = createEntitySchema.safeParse({
    name: "email",
    columns: [],
  });

  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.message).toBe("Entity name is reserved for integrations");
});

it.each([
  ["unknown fields", { name: "person", removeColumns: ["email"] }],
  ["a change without addColumns", { name: "person" }],
])("rejects %s", (_, input) => {
  expect(updateEntitySchema.safeParse(input).success).toBe(false);
});
