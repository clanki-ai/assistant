import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { findMissingContractColumns } from "./schema-validation.ts";

describe("findMissingContractColumns", () => {
  it.effect("returns columns that are absent from the existing entity", () =>
    Effect.gen(function* () {
      const missing = yield* findMissingContractColumns(
        [{ name: "email", type: "text", required: true }],
        [
          { name: "email", type: "text", required: true },
          { name: "name", type: "text", required: false },
        ],
      );

      expect(missing).toStrictEqual([{ name: "name", type: "text", required: false }]);
    }),
  );

  it.effect("refuses when an existing column has the wrong type", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        findMissingContractColumns(
          [{ name: "received_at", type: "text", required: true }],
          [{ name: "received_at", type: "integer", required: true }],
        ),
      );
      expect(error).toMatchObject({ code: "schema_conflict", status: 409 });
    }),
  );

  it.effect("refuses when a contract column is required but the existing column is optional", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        findMissingContractColumns(
          [{ name: "subject", type: "text", required: false }],
          [{ name: "subject", type: "text", required: true }],
        ),
      );
      expect(error).toMatchObject({ code: "schema_conflict", status: 409 });
    }),
  );
});
