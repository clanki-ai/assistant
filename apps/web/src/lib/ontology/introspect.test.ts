import { describe, expect, it } from "vite-plus/test";

import { tableInfoRowToEntityColumn, tableInfoRowToTableColumnInfo } from "./introspect.ts";

describe("ontology introspect", () => {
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
    ).toStrictEqual({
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
    ).toStrictEqual({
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
    ).toStrictEqual({
      name: "score",
      sqlType: "REAL",
      notNull: false,
      defaultValue: "0",
      primaryKey: false,
    });
  });
});
