import type { EntityColumn } from "@clanki/contracts/ontology/types";

export function formatCellValue(value: unknown) {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }

  if (typeof value === "symbol") {
    return value.toString();
  }

  if (typeof value === "function") {
    return value.name || "function";
  }

  return "—";
}

/** The column that names a row, if there is one. */
export function getRowPrimaryColumn(columns: EntityColumn[]): string | undefined {
  return columns.find((column) => column.type === "text" && column.name !== "id")?.name;
}

export function getRowPrimaryLabel(
  row: Partial<Record<string, string | number | boolean | null>>,
  columns: EntityColumn[],
) {
  const column = getRowPrimaryColumn(columns);
  const label = column && row[column];
  if (label !== undefined && label !== null) {
    return String(label);
  }

  return `#${row.id}`;
}

export function getEntityListColumns(columns: EntityColumn[]) {
  return columns.filter((column) => column.name !== "body_text" && column.name !== "body_html");
}

export function formatEntityDate(date: Date | string) {
  const value = typeof date === "string" ? new Date(date) : date;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}
