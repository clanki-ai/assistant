import { findTitleColumn, isLongColumn } from "@clanki/client/data/entities";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

const DETAIL_COUNT = 2;

/** What a list shows of a row: a title, if there is a column for it, and some more values. */
export function getListColumns(columns: readonly EntityColumn[]) {
  const title = findTitleColumn(columns);
  const details = columns
    .map(({ name }) => name)
    .filter((name) => name !== "id" && name !== title && !isLongColumn(name))
    .slice(0, DETAIL_COUNT);
  return { title, details };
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
