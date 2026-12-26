import type { ColumnType, EntityColumn } from "@clanki/contracts/ontology/types";
import { entityTableName } from "@clanki/db/entity-tables";
import { quoteIdentifier } from "@clanki/db/identifiers";

/** The table of an entity, quoted. The functions below take the names of entities, not of tables. */
export function entityTableSql(entityName: string): string {
  return quoteIdentifier(entityTableName(entityName));
}

function sqlType(type: ColumnType): string {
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

function columnSql(column: EntityColumn): string {
  return [
    quoteIdentifier(column.name),
    sqlType(column.type),
    ...(column.required ? ["NOT NULL"] : []),
  ].join(" ");
}

export function buildCreateTableSql(entityName: string, columns: readonly EntityColumn[]): string {
  const columnDefs = [
    `${quoteIdentifier("id")} INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL`,
    ...columns.map((column) => columnSql(column)),
  ];

  return `CREATE TABLE ${entityTableSql(entityName)} (${columnDefs.join(", ")})`;
}

export function buildAddColumnSql(entityName: string, column: EntityColumn): string {
  return `ALTER TABLE ${entityTableSql(entityName)} ADD COLUMN ${columnSql(column)}`;
}

export function buildAddForeignKeyColumnSql(
  sourceEntity: string,
  columnName: string,
  targetEntity: string,
  required: boolean,
): string {
  const parts = [
    quoteIdentifier(columnName),
    "INTEGER",
    ...(required ? ["NOT NULL"] : []),
    `REFERENCES ${entityTableSql(targetEntity)}(${quoteIdentifier("id")})`,
  ];

  return `ALTER TABLE ${entityTableSql(sourceEntity)} ADD COLUMN ${parts.join(" ")}`;
}
