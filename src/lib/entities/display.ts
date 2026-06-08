import type { EntityColumn } from "#/lib/ontology/types.ts";

export function formatCellValue(value: unknown) {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  return String(value);
}

export function getRowPrimaryLabel(
  row: Record<string, string | number | boolean | null>,
  columns: EntityColumn[],
) {
  const textColumn = columns.find((column) => column.type === "text" && column.name !== "id");
  if (textColumn && row[textColumn.name] != null) {
    return String(row[textColumn.name]);
  }

  return `#${row.id}`;
}

export function formatEntityDate(date: Date | string) {
  const value = typeof date === "string" ? new Date(date) : date;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}
