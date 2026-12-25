import { describe, expect, it } from "vite-plus/test";

import { classifySqliteStorageKind, sqliteTypeToColumnType } from "./sqlite-type.ts";

describe("sqlite type classification", () => {
  it("maps sqlite types to ontology column types", () => {
    expect(sqliteTypeToColumnType("TEXT")).toBe("text");
    expect(sqliteTypeToColumnType("INTEGER")).toBe("integer");
    expect(sqliteTypeToColumnType("REAL")).toBe("real");
    expect(sqliteTypeToColumnType("BOOLEAN")).toBe("boolean");
    expect(sqliteTypeToColumnType("")).toBe("text");
  });

  it("classifies storage kinds for row validation", () => {
    expect(classifySqliteStorageKind("TEXT")).toBe("text");
    expect(classifySqliteStorageKind("INTEGER")).toBe("integer");
    expect(classifySqliteStorageKind("REAL")).toBe("real");
    expect(classifySqliteStorageKind("FLOAT")).toBe("real");
    expect(classifySqliteStorageKind("DOUBLE")).toBe("real");
  });
});
