import { describe, expect, it } from "vitest";

import { OntologyError } from "./errors.ts";
import { parseListRowsQueryParams } from "./row-query.ts";
import {
  normalizeSqliteType,
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  validateRowValue,
  type TableColumnInfo,
} from "./row-validation.ts";
import {
  createRowsBodySchema,
  insertRowsBodySchema,
  insertRowsSchema,
  MAX_INSERT_ROWS,
} from "./types.ts";

const emailColumn: TableColumnInfo = {
  name: "email",
  sqlType: "TEXT",
  notNull: true,
  defaultValue: null,
  primaryKey: false,
};

const ageColumn: TableColumnInfo = {
  name: "age",
  sqlType: "INTEGER",
  notNull: false,
  defaultValue: null,
  primaryKey: false,
};

const activeColumn: TableColumnInfo = {
  name: "active",
  sqlType: "INTEGER",
  notNull: false,
  defaultValue: null,
  primaryKey: false,
};

const scoreColumn: TableColumnInfo = {
  name: "score",
  sqlType: "REAL",
  notNull: false,
  defaultValue: null,
  primaryKey: false,
};

const idColumn: TableColumnInfo = {
  name: "id",
  sqlType: "INTEGER",
  notNull: true,
  defaultValue: null,
  primaryKey: true,
};

const personColumns = [idColumn, emailColumn, ageColumn, activeColumn, scoreColumn];

describe("normalizeSqliteType", () => {
  it("maps sqlite column types", () => {
    expect(normalizeSqliteType("TEXT")).toBe("text");
    expect(normalizeSqliteType("INTEGER")).toBe("integer");
    expect(normalizeSqliteType("REAL")).toBe("real");
  });
});

describe("validateRowValue", () => {
  it("accepts valid values", () => {
    expect(validateRowValue(emailColumn, "a@b.com")).toBe("a@b.com");
    expect(validateRowValue(ageColumn, 42)).toBe(42);
    expect(validateRowValue(activeColumn, true)).toBe(1);
    expect(validateRowValue(scoreColumn, 1.5)).toBe(1.5);
    expect(validateRowValue(ageColumn, null)).toBeNull();
  });

  it("rejects invalid values", () => {
    expect(() => validateRowValue(emailColumn, 1)).toThrow(OntologyError);
    expect(() => validateRowValue(ageColumn, 1.5)).toThrow(OntologyError);
    expect(() => validateRowValue(emailColumn, null)).toThrow(OntologyError);
  });
});

describe("validateAndNormalizeRowValues", () => {
  it("normalizes provided values and omits optional columns", () => {
    expect(
      validateAndNormalizeRowValues(personColumns, {
        email: "a@b.com",
        age: 30,
      }),
    ).toEqual({
      email: "a@b.com",
      age: 30,
    });
  });

  it("rejects unknown columns and manual ids", () => {
    expect(() =>
      validateAndNormalizeRowValues(personColumns, {
        email: "a@b.com",
        unknown: "x",
      }),
    ).toThrow(OntologyError);

    expect(() =>
      validateAndNormalizeRowValues(personColumns, {
        id: 1,
        email: "a@b.com",
      }),
    ).toThrow(OntologyError);
  });

  it("requires not-null columns without defaults", () => {
    expect(() => validateAndNormalizeRowValues(personColumns, { age: 1 })).toThrow(OntologyError);
  });
});

describe("validatePartialRowValues", () => {
  it("normalizes only provided columns", () => {
    expect(
      validatePartialRowValues(personColumns, {
        email: "new@example.com",
      }),
    ).toEqual({
      email: "new@example.com",
    });
  });

  it("rejects empty updates, unknown columns, and manual ids", () => {
    expect(() => validatePartialRowValues(personColumns, {})).toThrow(OntologyError);

    expect(() =>
      validatePartialRowValues(personColumns, {
        email: "a@b.com",
        unknown: "x",
      }),
    ).toThrow(OntologyError);

    expect(() =>
      validatePartialRowValues(personColumns, {
        id: 1,
        email: "a@b.com",
      }),
    ).toThrow(OntologyError);
  });

  it("rejects null for required columns", () => {
    expect(() =>
      validatePartialRowValues(personColumns, {
        email: null,
      }),
    ).toThrow(OntologyError);
  });
});

describe("insert row schemas", () => {
  it("accepts single-row and bulk request bodies", () => {
    expect(createRowsBodySchema.parse({ values: { email: "a@b.com" } })).toEqual({
      values: { email: "a@b.com" },
    });
    expect(
      createRowsBodySchema.parse({
        rows: [{ email: "a@b.com" }, { email: "b@c.com" }],
      }),
    ).toEqual({
      rows: [{ email: "a@b.com" }, { email: "b@c.com" }],
    });
  });

  it("rejects empty bulk inserts and payloads over the row limit", () => {
    expect(() => insertRowsBodySchema.parse({ rows: [] })).toThrow(/Too small/);
    expect(() =>
      insertRowsSchema.parse({
        entity: "people",
        rows: Array.from({ length: MAX_INSERT_ROWS + 1 }, () => ({ email: "a@b.com" })),
      }),
    ).toThrow(/Too big/);
  });
});

describe("parseListRowsQueryParams", () => {
  it("parses filters, sort, order, and limit from query params", () => {
    const params = new URLSearchParams("email=a%40b.com&age=30&sort=email&order=desc&limit=25");

    expect(
      parseListRowsQueryParams(personColumns, params, {
        sort: "email",
        order: "desc",
        limit: 25,
      }),
    ).toEqual({
      sortColumn: "email",
      order: "DESC",
      limit: 25,
      filters: {
        email: "a@b.com",
        age: 30,
      },
    });
  });

  it("defaults sort to id and rejects unknown columns", () => {
    const params = new URLSearchParams("unknown=value");

    expect(() =>
      parseListRowsQueryParams(personColumns, params, {
        order: "asc",
        limit: 100,
      }),
    ).toThrow(OntologyError);
  });
});
