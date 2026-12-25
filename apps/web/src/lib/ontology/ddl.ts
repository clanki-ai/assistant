import type { ColumnType, EntityColumn } from "./types.ts";

export const IDENTIFIER_REGEX = /^[a-z][a-z0-9_]*$/;

export function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function sqlType(type: ColumnType): string {
  switch (type) {
    case "text":
      return "TEXT";
    case "integer":
      return "INTEGER";
    case "real":
      return "REAL";
    case "boolean":
      return "INTEGER";
    default: {
      const exhaustive: never = type;
      throw new Error(`Unsupported column type: ${String(exhaustive)}`);
    }
  }
}

export function buildCreateTableSql(tableName: string, columns: EntityColumn[]): string {
  const columnDefs = [
    `${quoteIdentifier("id")} INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL`,
    ...columns.map((column) => {
      const parts = [
        quoteIdentifier(column.name),
        sqlType(column.type),
        ...(column.required ? ["NOT NULL"] : []),
      ];
      return parts.join(" ");
    }),
  ];

  return `CREATE TABLE ${quoteIdentifier(tableName)} (${columnDefs.join(", ")})`;
}

export function buildAddColumnSql(tableName: string, column: EntityColumn): string {
  const parts = [
    quoteIdentifier(column.name),
    sqlType(column.type),
    ...(column.required ? ["NOT NULL"] : []),
  ];

  return `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${parts.join(" ")}`;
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

export function linkColumnName(linkName: string): string {
  return `${linkName}_id`;
}
