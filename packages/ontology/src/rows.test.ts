import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import {
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  validateRowValue,
} from "./row-validation.ts";
import {
  insertRowsBodySchema,
  MAX_INSERT_ROWS,
  updateRowBodySchema,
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

const dayColumn: EntityColumn = { name: "due", type: "date", required: false };
const timeColumn: EntityColumn = { name: "arrival", type: "datetime", required: false };

describe("dates and times", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Asia/Tokyo");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[EntityColumn, string | number, string | number]>([
    [dayColumn, "2026-12-30", "2026-12-30"],
    [timeColumn, 1_798_635_900_000, 1_798_635_900_000],
    [timeColumn, "2026-12-30T14:05:00+01:00", Date.parse("2026-12-30T13:05Z")],
    [timeColumn, "2026-12-30T13:05:00.000Z", Date.parse("2026-12-30T13:05Z")],
    [timeColumn, "2026-12-30T14:05", Date.parse("2026-12-30T05:05Z")],
  ])("saves in %o the value %s as %s", (column, value, saved) => {
    expect(Effect.runSync(validateRowValue(column, value))).toBe(saved);
  });

  it.each<[EntityColumn, string | number | boolean, RegExp]>([
    [dayColumn, "2026-02-30", /"due" must be a day that exists, such as 2026-12-30/],
    [dayColumn, "2026-12-30T14:05", /without a time/],
    [dayColumn, 1_798_635_900_000, /must be a day/],
    [timeColumn, "2026-12-30", /must have a time too, such as 2026-12-30T14:05.*type date/],
    [timeColumn, "tomorrow", /"arrival" must be a time that exists.*Asia\/Tokyo/],
    [timeColumn, true, /must be a time/],
    // JavaScript has no such time, so nothing could read it back.
    [timeColumn, 9e15, /must be a time/],
  ])("refuses in %o the value %s", (column, value, message) => {
    expect(() => Effect.runSync(validateRowValue(column, value))).toThrow(message);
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
});

const parse = (schema: Schema.Decoder<unknown>, value: unknown) =>
  Schema.decodeUnknownSync(schema)(value);

describe("row schemas", () => {
  it("rejects empty bulk inserts and payloads over the row limit", () => {
    expect(() => parse(insertRowsBodySchema, { rows: [] })).toThrow(/length of at least 1/);
    expect(() =>
      parse(insertRowsBodySchema, {
        rows: Array.from({ length: MAX_INSERT_ROWS + 1 }, () => ({ email: "a@b.com" })),
      }),
    ).toThrow(/length of at most 100/);
  });

  it("rejects empty updates", () => {
    expect(() => parse(updateRowBodySchema, { values: {} })).toThrow(/At least one value/);
  });
});
