import type { ColumnType } from "@clanki/contracts/ontology/types";

export type SqliteStorageKind = "text" | "integer" | "real";

function normalizeSqliteTypeName(sqlType: string): string {
  return sqlType.trim().toUpperCase();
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
  if (normalizeSqliteTypeName(sqliteType).includes("BOOL")) {
    return "boolean";
  }

  return classifySqliteStorageKind(sqliteType);
}
