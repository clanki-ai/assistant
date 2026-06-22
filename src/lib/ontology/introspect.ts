import { sql } from "drizzle-orm";

import type { getDb } from "#/db/index.ts";

import { quoteIdentifier } from "./ddl.ts";
import type { ColumnType, EntityColumn, TableColumnInfo } from "./types.ts";

export type TableInfoRow = {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

export type SqliteStorageKind = "text" | "integer" | "real";

export function classifySqliteStorageType(sqlType: string): SqliteStorageKind {
  const normalized = sqlType.trim().toUpperCase();

  if (normalized.includes("INT")) {
    return "integer";
  }

  if (normalized.includes("REAL") || normalized.includes("FLOA") || normalized.includes("DOUB")) {
    return "real";
  }

  return "text";
}

export function sqliteTypeToColumnType(sqliteType: string): ColumnType {
  const normalized = sqliteType.trim().toUpperCase();

  if (normalized.includes("BOOL")) {
    return "boolean";
  }

  return classifySqliteStorageType(sqliteType);
}

export function tableInfoRowToEntityColumn(row: TableInfoRow): EntityColumn {
  return {
    name: row.name,
    type: sqliteTypeToColumnType(row.type),
    required: row.notnull === 1,
  };
}

export function tableInfoRowToTableColumnInfo(row: TableInfoRow): TableColumnInfo {
  return {
    name: row.name,
    sqlType: row.type,
    notNull: row.notnull === 1,
    defaultValue: row.dflt_value,
    primaryKey: row.pk === 1,
  };
}

export async function getTableInfo(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<TableInfoRow[]> {
  return db.all<TableInfoRow>(sql.raw(`PRAGMA table_info(${quoteIdentifier(tableName)})`));
}

export async function getTableColumnInfo(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<TableColumnInfo[]> {
  const rows = await getTableInfo(db, tableName);
  return rows.map(tableInfoRowToTableColumnInfo);
}

export async function getEntityColumns(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<EntityColumn[]> {
  const rows = await getTableInfo(db, tableName);
  return rows.map(tableInfoRowToEntityColumn);
}
