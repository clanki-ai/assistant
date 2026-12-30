import {
  findTitleColumn,
  formatValue,
  isLongColumn,
  type ShownColumn,
} from "@clanki/client/data/entities";
import type { ColumnShape, RowValues } from "@clanki/contracts/ontology/types";

const DETAIL_COUNT = 2;

type ListedColumn = ColumnShape & Pick<ShownColumn, "target">;

export function getListColumns<Column extends ListedColumn>(columns: readonly Column[]) {
  const title = findTitleColumn(columns);
  const others = columns.filter(({ name }) => name !== title && !isLongColumn(name));
  // The one on the right of every row, to compare them.
  const number = others.find(
    ({ name, type, target }) =>
      target === null && (type === "integer" || type === "real") && !name.endsWith("_at"),
  );
  const details = others.filter((column) => column !== number).slice(0, DETAIL_COUNT);
  return { title, number, details };
}

/** With the decimals of `countDecimals`, so that the numbers of a list line up. */
export function formatNumber(
  row: Partial<RowValues>,
  column: Pick<ShownColumn, "name" | "type" | "target">,
  decimals: number | null,
  timeZone: string | undefined,
): string | null {
  const value = row[column.name];
  if (typeof value !== "number") {
    return null;
  }
  return decimals === null
    ? formatValue(row, column, timeZone)
    : value.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
}

/** Without the names of the columns, except where the value says nothing by itself. */
export const describeRow = (
  row: Partial<RowValues>,
  columns: ReadonlyArray<Pick<ShownColumn, "name" | "type" | "target" | "label">>,
  timeZone: string | undefined,
) =>
  columns
    .filter(({ name }) => row[name] !== null && row[name] !== undefined && row[name] !== "")
    .map((column) => {
      const text = formatValue(row, column, timeZone);
      const isClear = column.type === "text" || column.target !== null;
      return isClear ? text : `${column.label}: ${text}`;
    });

/** iOS draws nothing at all for a text that is too high. */
const PIECE_LINES = 40;
const LINE_PARTS = /.{1,1000}/gsu;
const PIECE_LENGTH = 1000;

export function toPieces(text: string): string[] {
  const pieces: string[] = [];
  let piece: string[] = [];
  let length = 0;
  for (const line of text.split(/\r\n|[\n\r\u2028\u2029]/u)) {
    for (const part of line.match(LINE_PARTS) ?? [""]) {
      const isFull = piece.length === PIECE_LINES || length + part.length > PIECE_LENGTH;
      // One part can be too long by itself, because an emoji counts as two.
      if (isFull && piece.length > 0) {
        pieces.push(piece.join("\n"));
        piece = [];
        length = 0;
      }
      piece.push(part);
      length += part.length;
    }
  }
  return [...pieces, piece.join("\n")];
}
