import { diffLines, diffWordsWithSpace } from "diff";

import { takePart } from "./text.ts";
import type { DiffPart, DiffPiece } from "./types.ts";

/** What stays the same shows this much around a change. */
const CONTEXT = { lines: 2, characters: 160 };
/** Folding less than this hides more than it helps. */
const SMALLEST_FOLD = { lines: 4, characters: 200 };

const countLetters = (text: string) => text.replaceAll(/\s/g, "").length;

const countKept = (pieces: readonly DiffPiece[]) =>
  pieces.reduce((sum, { text, change }) => sum + (change ? 0 : countLetters(text)), 0);

const replaceText = (removed: string, added: string): DiffPiece[] => [
  ...(removed === "" ? [] : [{ text: removed, change: "removed" as const }]),
  ...(added === "" ? [] : [{ text: added, change: "added" as const }]),
];

/** Words that change next to each other are one change, so that they read as a phrase. */
function compareWords(before: string, after: string): DiffPiece[] {
  const pieces: DiffPiece[] = [];
  let removed = "";
  let added = "";
  const words = diffWordsWithSpace(before, after);
  for (const [index, word] of words.entries()) {
    if (word.removed) {
      removed += word.value;
    } else if (word.added) {
      added += word.value;
    } else if (
      removed + added !== "" &&
      index < words.length - 1 &&
      /^[^\S\n]+$/.test(word.value)
    ) {
      removed += word.value;
      added += word.value;
    } else {
      pieces.push(...replaceText(removed, added), { text: word.value });
      removed = "";
      added = "";
    }
  }
  return [...pieces, ...replaceText(removed, added)];
}

/** Lines with little in common are replaced as a whole, because loose words would not read well. */
function compareLines(before: string, after: string): DiffPiece[] {
  const words = compareWords(before, after);
  const shortest = Math.min(countLetters(before), countLetters(after));
  return countKept(words) * 2 >= shortest ? words : replaceText(before, after);
}

function comparePieces(before: string, after: string): DiffPiece[] {
  const pieces: DiffPiece[] = [];
  let removed = "";
  for (const line of diffLines(before, after)) {
    if (line.removed) {
      removed = line.value;
    } else if (line.added) {
      pieces.push(...compareLines(removed, line.value));
      removed = "";
    } else {
      pieces.push(...replaceText(removed, ""), { text: line.value });
      removed = "";
    }
  }
  return joinKept([...pieces, ...replaceText(removed, "")]);
}

/** Text that stays around a change of words goes on in the lines next to it. */
function joinKept(pieces: readonly DiffPiece[]): DiffPiece[] {
  const joined: DiffPiece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (last && !last.change && !piece.change) {
      joined[joined.length - 1] = { text: last.text + piece.text };
    } else {
      joined.push(piece);
    }
  }
  return joined;
}

/** Where the text that follows a change can be folded: after a whole line or word. */
function findFoldStart(text: string): number {
  const near = takePart(text, CONTEXT);
  return near.length === text.length || near.endsWith("\n")
    ? near.length
    : near.lastIndexOf(" ") + 1;
}

/** Where the text that leads to a change has to show again. */
function findFoldEnd(text: string): number {
  const lines = text.split("\n").slice(-CONTEXT.lines).join("\n");
  if (lines.length <= CONTEXT.characters) {
    return text.length - lines.length;
  }
  const start = text.length - CONTEXT.characters;
  const cut = text.indexOf("\n", start);
  const space = cut === -1 ? text.indexOf(" ", start) : cut;
  return space === -1 ? text.length : space + 1;
}

function foldKept(text: string, isFirst: boolean, isLast: boolean): DiffPart[] {
  const start = isFirst ? 0 : findFoldStart(text);
  const end = isLast ? text.length : findFoldEnd(text);
  const middle = text.slice(start, end);
  if (
    middle.length < SMALLEST_FOLD.characters &&
    middle.split("\n").length <= SMALLEST_FOLD.lines
  ) {
    return [{ pieces: [{ text }], isFolded: false }];
  }
  return [
    { pieces: [{ text: text.slice(0, start) }], isFolded: false },
    { pieces: [{ text: middle }], isFolded: true },
    { pieces: [{ text: text.slice(end) }], isFolded: false },
  ].filter(({ pieces }) => pieces.some((piece) => piece.text !== ""));
}

/** Null when the texts have too little in common to show them as one. */
export function compareTexts(before: string, after: string): DiffPart[] | null {
  const pieces = comparePieces(before, after);
  if (countKept(pieces) === 0) {
    return null;
  }
  const parts: DiffPart[] = [];
  for (const [index, piece] of pieces.entries()) {
    const found = piece.change
      ? [{ pieces: [piece], isFolded: false }]
      : foldKept(piece.text, index === 0, index === pieces.length - 1);
    for (const part of found) {
      const last = parts.at(-1);
      if (last && !last.isFolded && !part.isFolded) {
        last.pieces.push(...part.pieces);
      } else {
        parts.push(part);
      }
    }
  }
  return parts;
}
