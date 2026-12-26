import type { EntityColumn, RowValues } from "@clanki/contracts/ontology/types";

export function formatCellValue(value: RowValues[string] | undefined) {
  return value === null || value === undefined ? "—" : String(value);
}

/** The column that names a row, if there is one. */
export function getRowPrimaryColumn(columns: readonly EntityColumn[]): string | undefined {
  return columns.find((column) => column.type === "text" && column.name !== "id")?.name;
}

export function getRowPrimaryLabel(
  row: Partial<Record<string, string | number | boolean | null>>,
  columns: readonly EntityColumn[],
) {
  const column = getRowPrimaryColumn(columns);
  const label = column && row[column];
  if (label !== undefined && label !== null) {
    return String(label);
  }

  return `#${row.id}`;
}

export function getEntityListColumns(columns: readonly EntityColumn[]) {
  return columns.filter((column) => column.name !== "body_text" && column.name !== "body_html");
}

export function formatEntityDate(date: Date) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
