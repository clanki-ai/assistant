import type { EntityColumn } from "@clanki/contracts/ontology/types";

export function formatCellValue(value: string | number | boolean | null | undefined) {
  return value === null || value === undefined ? "—" : String(value);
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

export function formatEntityDate(date: Date) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
