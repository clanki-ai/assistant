import { sql } from "drizzle-orm";

import type { getDb } from "@clanki/db";

import { entityTableSql } from "./ddl.ts";
import type { TableColumnInfo } from "./row-validation.ts";
import { sqliteTypeToColumnType } from "./sqlite-type.ts";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

export type TableInfoRow = {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

export async function readTableInfo(
  db: ReturnType<typeof getDb>,
  entityName: string,
): Promise<TableInfoRow[]> {
  return db.all<TableInfoRow>(sql.raw(`PRAGMA table_info(${entityTableSql(entityName)})`));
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

export async function getEntityColumns(
  db: ReturnType<typeof getDb>,
  entityName: string,
): Promise<EntityColumn[]> {
  const rows = await readTableInfo(db, entityName);
  return rows.map((row) => tableInfoRowToEntityColumn(row));
}

export async function getTableColumns(
  db: ReturnType<typeof getDb>,
  entityName: string,
): Promise<TableColumnInfo[]> {
  const rows = await readTableInfo(db, entityName);
  return rows.map((row) => tableInfoRowToTableColumnInfo(row));
}
