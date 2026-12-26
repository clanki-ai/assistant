import { sql } from "drizzle-orm";

import type { Database } from "@clanki/db";
import { trustRows } from "@clanki/db/trust-rows";

import { entityTableSql } from "./ddl.ts";
import type { TableColumnInfo } from "./row-validation.ts";
import { sqliteTypeToColumnType } from "./sqlite-type.ts";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

type TableInfoRow = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

async function readTableInfo(db: Database, entityName: string): Promise<TableInfoRow[]> {
  return trustRows(await db.all(sql.raw(`PRAGMA table_info(${entityTableSql(entityName)})`)));
}

function tableInfoRowToEntityColumn(row: TableInfoRow): EntityColumn {
  return {
    name: row.name,
    type: sqliteTypeToColumnType(row.type),
    required: row.notnull === 1,
  };
}

function tableInfoRowToTableColumnInfo(row: TableInfoRow): TableColumnInfo {
  return {
    name: row.name,
    sqlType: row.type,
    notNull: row.notnull === 1,
    defaultValue: row.dflt_value,
    primaryKey: row.pk === 1,
  };
}

export async function getEntityColumns(db: Database, entityName: string): Promise<EntityColumn[]> {
  const rows = await readTableInfo(db, entityName);
  return rows.map((row) => tableInfoRowToEntityColumn(row));
}

export async function getTableColumns(
  db: Database,
  entityName: string,
): Promise<TableColumnInfo[]> {
  const rows = await readTableInfo(db, entityName);
  return rows.map((row) => tableInfoRowToTableColumnInfo(row));
}
