import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { createEntitySchema } from "./types.ts";

it("rejects integration-reserved entity names", () => {
  const result = Schema.decodeUnknownResult(createEntitySchema)({ name: "email", columns: [] });

  expect(Result.isFailure(result) && result.failure.message).toContain(
    "Entity name is reserved for integrations",
  );
});
