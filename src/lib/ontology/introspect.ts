import { sql } from "drizzle-orm";

import type { getDb } from "#/db/index.ts";

import { quoteIdentifier } from "./ddl.ts";
import type { ColumnType, EntityColumn } from "./types.ts";

type TableInfoRow = {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

export function sqliteTypeToColumnType(sqliteType: string): ColumnType {
  const normalized = sqliteType.trim().toUpperCase();

  if (normalized.includes("BOOL")) {
    return "boolean";
  }

  if (normalized.includes("INT")) {
    return "integer";
  }

  if (normalized.includes("REAL") || normalized.includes("FLOA") || normalized.includes("DOUB")) {
    return "real";
  }

  return "text";
}

export function tableInfoRowToEntityColumn(row: TableInfoRow): EntityColumn {
  return {
    name: row.name,
    type: sqliteTypeToColumnType(row.type),
    required: row.notnull === 1,
  };
}

export async function getEntityColumns(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<EntityColumn[]> {
  const rows = await db.all<TableInfoRow>(
    sql.raw(`PRAGMA table_info(${quoteIdentifier(tableName)})`),
  );

  return rows.map(tableInfoRowToEntityColumn);
}
