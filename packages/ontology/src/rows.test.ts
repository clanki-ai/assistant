import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import {
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  validateRowValue,
} from "./row-validation.ts";
import {
  deleteRowSchema,
  insertRowsBodySchema,
  insertRowsSchema,
  MAX_INSERT_ROWS,
  updateRowBodySchema,
  updateRowSchema,
  type EntityColumn,
} from "@clanki/contracts/ontology/types";

const emailColumn: EntityColumn = { name: "email", type: "text", required: true };
const ageColumn: EntityColumn = { name: "age", type: "integer", required: false };
const scoreColumn: EntityColumn = { name: "score", type: "real", required: false };
const idColumn: EntityColumn = { name: "id", type: "integer", required: true };

const personColumns = [idColumn, emailColumn, ageColumn, scoreColumn];

describe("validateRowValue", () => {
  it("accepts valid values", () => {
    expect(Effect.runSync(validateRowValue(emailColumn, "a@b.com"))).toBe("a@b.com");
    expect(Effect.runSync(validateRowValue(ageColumn, 42))).toBe(42);
    expect(Effect.runSync(validateRowValue(ageColumn, true))).toBe(1);
    expect(Effect.runSync(validateRowValue(scoreColumn, 1.5))).toBe(1.5);
    expect(Effect.runSync(validateRowValue(ageColumn, null))).toBeNull();
  });

  it("rejects invalid values", () => {
    expect(() => Effect.runSync(validateRowValue(emailColumn, 1))).toThrow(AppError);
    expect(() => Effect.runSync(validateRowValue(ageColumn, 1.5))).toThrow(AppError);
    // The database client cannot read such a number back.
    expect(() => Effect.runSync(validateRowValue(ageColumn, 2 ** 53))).toThrow(AppError);
    expect(() => Effect.runSync(validateRowValue(emailColumn, null))).toThrow(AppError);
  });
});

describe("validateAndNormalizeRowValues", () => {
  it("rejects unknown columns and manual ids", () => {
    expect(() =>
      Effect.runSync(
        validateAndNormalizeRowValues(personColumns, {
          email: "a@b.com",
          unknown: "x",
        }),
      ),
    ).toThrow(AppError);

    expect(() =>
      Effect.runSync(
        validateAndNormalizeRowValues(personColumns, {
          id: 1,
          email: "a@b.com",
        }),
      ),
    ).toThrow(AppError);
  });

  it("requires the required columns", () => {
    expect(() => Effect.runSync(validateAndNormalizeRowValues(personColumns, { age: 1 }))).toThrow(
      AppError,
    );
  });
});

describe("validatePartialRowValues", () => {
  it("rejects empty updates, unknown columns, and manual ids", () => {
    expect(() => Effect.runSync(validatePartialRowValues(personColumns, {}))).toThrow(AppError);

    expect(() =>
      Effect.runSync(
        validatePartialRowValues(personColumns, {
          email: "a@b.com",
          unknown: "x",
        }),
      ),
    ).toThrow(AppError);

    expect(() =>
      Effect.runSync(
        validatePartialRowValues(personColumns, {
          id: 1,
          email: "a@b.com",
        }),
      ),
    ).toThrow(AppError);
  });

  it("rejects null for required columns", () => {
    expect(() =>
      Effect.runSync(
        validatePartialRowValues(personColumns, {
          email: null,
        }),
      ),
    ).toThrow(AppError);
  });
});

const parse = (schema: Schema.Decoder<unknown>, value: unknown) =>
  Schema.decodeUnknownSync(schema)(value);

describe("row schemas", () => {
  it("rejects empty bulk inserts and payloads over the row limit", () => {
    expect(() => parse(insertRowsBodySchema, { rows: [] })).toThrow(/length of at least 1/);
    expect(() =>
      parse(insertRowsSchema, {
        entity: "people",
        rows: Array.from({ length: MAX_INSERT_ROWS + 1 }, () => ({ email: "a@b.com" })),
      }),
    ).toThrow(/length of at most 100/);
  });

  it("rejects empty updates", () => {
    expect(() => parse(updateRowBodySchema, { values: {} })).toThrow(/At least one value/);
  });

  it.each([
    ["update", updateRowSchema, { values: { email: "new@example.com" } }],
    ["delete", deleteRowSchema, {}],
  ])("rejects invalid row ids for %s", (_, schema, rest) => {
    expect(() => parse(schema, { entity: "people", rowId: 0, ...rest })).toThrow(/greater than 0/);
  });

  it.each([
    ["insert", insertRowsSchema, { rows: [{ subject: "Hi" }] }],
    ["update", updateRowSchema, { rowId: 1, values: { subject: "Updated" } }],
    ["delete", deleteRowSchema, { rowId: 1 }],
  ])("rejects integration-managed entity names for %s", (_, schema, rest) => {
    for (const entity of ["email", "person"]) {
      expect(() => parse(schema, { entity, ...rest })).toThrow(/integration-managed entities/);
    }
  });
});
