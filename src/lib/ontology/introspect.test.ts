import { describe, expect, it } from "vitest";

import {
  classifySqliteStorageType,
  sqliteTypeToColumnType,
  tableInfoRowToEntityColumn,
  tableInfoRowToTableColumnInfo,
} from "./introspect.ts";

describe("ontology introspect", () => {
  it("maps sqlite types to ontology column types", () => {
    expect(sqliteTypeToColumnType("TEXT")).toBe("text");
    expect(sqliteTypeToColumnType("INTEGER")).toBe("integer");
    expect(sqliteTypeToColumnType("REAL")).toBe("real");
    expect(sqliteTypeToColumnType("BOOLEAN")).toBe("boolean");
    expect(sqliteTypeToColumnType("")).toBe("text");
  });

  it("classifies sqlite storage types for row validation and query parsing", () => {
    expect(classifySqliteStorageType("TEXT")).toBe("text");
    expect(classifySqliteStorageType("INTEGER")).toBe("integer");
    expect(classifySqliteStorageType("REAL")).toBe("real");
    expect(classifySqliteStorageType("FLOAT")).toBe("real");
    expect(classifySqliteStorageType("BOOLEAN")).toBe("text");
  });

  it("maps pragma table_info rows to entity columns", () => {
    expect(
      tableInfoRowToEntityColumn({
        cid: 0,
        name: "email",
        type: "TEXT",
        notnull: 1,
        dflt_value: null,
        pk: 0,
      }),
    ).toEqual({
      name: "email",
      type: "text",
      required: true,
    });

    expect(
      tableInfoRowToEntityColumn({
        cid: 0,
        name: "id",
        type: "INTEGER",
        notnull: 1,
        dflt_value: null,
        pk: 1,
      }),
    ).toEqual({
      name: "id",
      type: "integer",
      required: true,
    });
  });

  it("maps pragma table_info rows to table column info", () => {
    expect(
      tableInfoRowToTableColumnInfo({
        cid: 0,
        name: "email",
        type: "TEXT",
        notnull: 1,
        dflt_value: null,
        pk: 0,
      }),
    ).toEqual({
      name: "email",
      sqlType: "TEXT",
      notNull: true,
      defaultValue: null,
      primaryKey: false,
    });
  });
});
