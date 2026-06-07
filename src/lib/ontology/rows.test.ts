import { describe, expect, it } from "vitest";

import { OntologyError } from "./errors.ts";
import {
  normalizeSqliteType,
  validateAndNormalizeRowValues,
  validateRowValue,
  type TableColumnInfo,
} from "./row-validation.ts";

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
