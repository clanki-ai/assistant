import type { ColumnShape, ColumnType, EntityColumn } from "@clanki/contracts/ontology/types";
import { quoteIdentifier } from "@clanki/db/raw-sql";

const SQL_TYPES: Record<ColumnType, string> = {
  text: "TEXT",
  integer: "INTEGER",
  real: "REAL",
  // SQLite keeps it as 1 or 0. The name tells it from an integer.
  boolean: "BOOLEAN",
  // Text such as 2026-12-30.
  date: "DATE",
  // Milliseconds since 1970 in UTC.
  datetime: "DATETIME",
};

function columnSql(column: ColumnShape): string {
  return [
    quoteIdentifier(column.name),
    SQL_TYPES[column.type],
    ...(column.required ? ["NOT NULL"] : []),
  ].join(" ");
}

export function buildCreateTableSql(tableName: string, columns: readonly EntityColumn[]): string {
  const columnDefs = [
    `${quoteIdentifier("id")} INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL`,
    ...columns.map((column) => columnSql(column)),
  ];

  return `CREATE TABLE ${quoteIdentifier(tableName)} (${columnDefs.join(", ")})`;
}

export function buildAddColumnSql(tableName: string, column: EntityColumn): string {
  return `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${columnSql(column)}`;
}

/**
 * Changes only what the table declares, not the values in it. libSQL sees a new name when the two are
 * not quoted the same.
 */
export function buildChangeColumnTypeSql(tableName: string, column: ColumnShape): string {
  return `ALTER TABLE ${quoteIdentifier(tableName)} ALTER COLUMN ${quoteIdentifier(column.name)} TO ${columnSql(column)}`;
}

export function buildAddForeignKeyColumnSql(
  sourceTable: string,
  columnName: string,
  targetTable: string,
  required: boolean,
): string {
  const parts = [
    quoteIdentifier(columnName),
    "INTEGER",
    ...(required ? ["NOT NULL"] : []),
    `REFERENCES ${quoteIdentifier(targetTable)}(${quoteIdentifier("id")})`,
  ];

  return `ALTER TABLE ${quoteIdentifier(sourceTable)} ADD COLUMN ${parts.join(" ")}`;
}

/** Quotes both names within its own, because the tables of old entities can have any name. So no two are the same. */
export function buildCreateIndexSql(tableName: string, columnName: string): string {
  const table = quoteIdentifier(tableName);
  const column = quoteIdentifier(columnName);
  return `CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`${table}.${column}`)} ON ${table} (${column})`;
}
