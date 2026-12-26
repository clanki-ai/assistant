import type { ColumnType } from "@clanki/contracts/ontology/types";

export type SqliteStorageKind = "text" | "integer" | "real";

function normalizeSqliteTypeName(sqlType: string): string {
  return sqlType.trim().toUpperCase();
}

export function isBooleanSqliteType(sqlType: string): boolean {
  return normalizeSqliteTypeName(sqlType).includes("BOOL");
}

export function classifySqliteStorageKind(sqlType: string): SqliteStorageKind {
  const normalized = normalizeSqliteTypeName(sqlType);

  if (normalized.includes("INT")) {
    return "integer";
  }

  if (normalized.includes("REAL") || normalized.includes("FLOA") || normalized.includes("DOUB")) {
    return "real";
  }

  return "text";
}

export function sqliteTypeToColumnType(sqliteType: string): ColumnType {
  if (isBooleanSqliteType(sqliteType)) {
    return "boolean";
  }

  return classifySqliteStorageKind(sqliteType);
}

export function isIntegerSqliteType(sqlType: string): boolean {
  return classifySqliteStorageKind(sqlType) === "integer";
}

export function isRealSqliteType(sqlType: string): boolean {
  return classifySqliteStorageKind(sqlType) === "real";
}
