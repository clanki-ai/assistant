import { describe, expect, it } from "vitest";

import {
  classifySqliteStorageKind,
  isBooleanSqliteType,
  isIntegerSqliteType,
  isRealSqliteType,
  sqliteTypeToColumnType,
} from "./sqlite-type.ts";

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

  it("detects boolean, integer, and real sqlite types", () => {
    expect(isBooleanSqliteType("BOOLEAN")).toBe(true);
    expect(isBooleanSqliteType("INTEGER")).toBe(false);
    expect(isIntegerSqliteType("INTEGER")).toBe(true);
    expect(isIntegerSqliteType("BOOLEAN")).toBe(false);
    expect(isRealSqliteType("REAL")).toBe(true);
    expect(isRealSqliteType("FLOAT")).toBe(true);
  });
});
