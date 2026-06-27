import { and, eq, isNotNull, sql } from "drizzle-orm";

import type { getDb } from "#/db/index.ts";
import { ontologyEntities, ontologyEntityColumns } from "#/db/schema.ts";

import { quoteIdentifier } from "./ddl.ts";
import type { TableColumnInfo } from "./row-validation.ts";
import { sqliteTypeToColumnType } from "./sqlite-type.ts";
import type { EntityColumn } from "./types.ts";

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
  tableName: string,
): Promise<TableInfoRow[]> {
  return db.all<TableInfoRow>(sql.raw(`PRAGMA table_info(${quoteIdentifier(tableName)})`));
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

export async function getColumnDescriptions(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<Map<string, string>> {
  const rows = await db
    .select({
      columnName: ontologyEntityColumns.columnName,
      description: ontologyEntityColumns.description,
    })
    .from(ontologyEntityColumns)
    .innerJoin(ontologyEntities, eq(ontologyEntityColumns.entityId, ontologyEntities.id))
    .where(and(eq(ontologyEntities.name, tableName), isNotNull(ontologyEntityColumns.description)));

  const descriptions = new Map<string, string>();
  for (const row of rows) {
    if (row.description !== null) {
      descriptions.set(row.columnName, row.description);
    }
  }

  return descriptions;
}

export async function getEntityColumns(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<EntityColumn[]> {
  const [rows, descriptions] = await Promise.all([
    readTableInfo(db, tableName),
    getColumnDescriptions(db, tableName),
  ]);

  return rows.map((row) => {
    const column = tableInfoRowToEntityColumn(row);
    const description = descriptions.get(column.name);
    return description === undefined ? column : { ...column, description };
  });
}

export async function getTableColumns(
  db: ReturnType<typeof getDb>,
  tableName: string,
): Promise<TableColumnInfo[]> {
  const rows = await readTableInfo(db, tableName);
  return rows.map(tableInfoRowToTableColumnInfo);
}
