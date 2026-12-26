import type { EntityColumn, rowRecordSchema, RowValues } from "@clanki/contracts/ontology/types";

type RowRecord = typeof rowRecordSchema.Type;
type Value = RowValues[string] | undefined;

/** The whole text of a mail is only for the screen of one row. */
const LONG_COLUMNS = new Set(["body_text", "body_html"]);
const DETAIL_COUNT = 2;

/** What a list shows of a row: a title, if there is a column for it, and some more values. */
export function getListColumns(columns: readonly EntityColumn[]) {
  const title = columns.find(({ name, type }) => type === "text" && !LONG_COLUMNS.has(name))?.name;
  const details = columns
    .map(({ name }) => name)
    .filter((name) => name !== "id" && name !== title && !LONG_COLUMNS.has(name))
    .slice(0, DETAIL_COUNT);
  return { title, details };
}

export function formatValue(value: Value): string {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

export function getRowTitle(row: RowRecord, column: string | undefined): string {
  const title = column === undefined ? "" : String(row[column] ?? "").trim();
  return title === "" ? `#${row.id}` : title;
}

/** iOS draws nothing at all for a text that is too high. */
const PIECE_LINES = 40;
const LINE_PARTS = /.{1,1000}/gsu;
const PIECE_LENGTH = 1000;

/** Cuts a text into pieces to show below each other, each short enough for iOS to draw. */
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
