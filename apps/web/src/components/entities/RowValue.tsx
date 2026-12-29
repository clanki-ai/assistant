import {
  entitiesQuery,
  findTitleColumn,
  formatValue,
  rowTitlesQuery,
  type ShownColumn,
} from "@clanki/client/data/entities";
import { useQuery } from "@clanki/client/react";
import type { RowValues } from "@clanki/contracts/ontology/types";

type RowValueProps = {
  row: RowValues;
  column: ShownColumn;
  /** From `countDecimals`. */
  decimals?: number | null;
};

/** A link to another table shows the name of that row. */
export function RowValue({ row, column, decimals = null }: RowValueProps) {
  const value = row[column.name];
  if (decimals !== null && typeof value === "number") {
    return value.toFixed(decimals);
  }
  return column.target !== null && typeof value === "number" ? (
    <LinkedRowName entity={column.target} rowId={value} fallback={formatValue(row, column)} />
  ) : (
    formatValue(row, column)
  );
}

/** The fallback says which row it is while its name is not known, or when it is gone. */
export function LinkedRowName({
  entity,
  rowId,
  fallback,
}: {
  entity: string;
  rowId: number;
  fallback: string;
}) {
  const { data: entities } = useQuery(entitiesQuery());
  const target = entities?.find(({ name }) => name === entity);
  const column = target && findTitleColumn(target.columns);
  const { data: titles } = useQuery(column === undefined ? null : rowTitlesQuery(entity, column));
  return titles?.get(rowId) ?? fallback;
}
