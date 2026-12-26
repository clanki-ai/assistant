import type { ColumnType, EntityColumn } from "@clanki/contracts/ontology/types";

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

function columnDefinition(column: EntityColumn): string {
  return [
    quoteIdentifier(column.name),
    sqlType(column.type),
    ...(column.required ? ["NOT NULL"] : []),
  ].join(" ");
}

export function buildCreateTableSql(tableName: string, columns: EntityColumn[]): string {
  const columnDefs = [
    `${quoteIdentifier("id")} INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL`,
    ...columns.map((column) => columnDefinition(column)),
  ];

  return `CREATE TABLE ${quoteIdentifier(tableName)} (${columnDefs.join(", ")})`;
}

export function buildAddColumnSql(tableName: string, column: EntityColumn): string {
  return `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${columnDefinition(column)}`;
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
