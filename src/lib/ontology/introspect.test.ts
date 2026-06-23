import { describe, expect, it } from "vitest";

import { tableInfoRowToEntityColumn, tableInfoRowToTableColumnInfo } from "./introspect.ts";
import { sqliteTypeToColumnType } from "./sqlite-type.ts";

describe("ontology introspect", () => {
  it("maps sqlite types to ontology column types", () => {
    expect(sqliteTypeToColumnType("TEXT")).toBe("text");
    expect(sqliteTypeToColumnType("INTEGER")).toBe("integer");
    expect(sqliteTypeToColumnType("REAL")).toBe("real");
    expect(sqliteTypeToColumnType("BOOLEAN")).toBe("boolean");
    expect(sqliteTypeToColumnType("")).toBe("text");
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
        cid: 1,
        name: "score",
        type: "REAL",
        notnull: 0,
        dflt_value: "0",
        pk: 0,
      }),
    ).toEqual({
      name: "score",
      sqlType: "REAL",
      notNull: false,
      defaultValue: "0",
      primaryKey: false,
    });
  });
});
