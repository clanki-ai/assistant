import type { Inline } from "./types.ts";

/** These hide, break lines or reorder text without being seen. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?! )\p{Zs}/gu;

/** Line breaks and tabs do not count, because JSON escapes them. */
export function countHidden(input: unknown): number {
  return JSON.stringify(input ?? null).match(HIDDEN)?.length ?? 0;
}

type TextPiece = { text: string; isHidden: boolean };

/** Splits off every character that nobody would see, and gives it a name. */
export function splitHidden(text: string, { keepLines = false } = {}): TextPiece[] {
  const pieces: TextPiece[] = [];
  let end = 0;
  for (const { 0: character, index } of text.matchAll(HIDDEN)) {
    if (keepLines && (character === "\n" || character === "\t")) {
      continue;
    }
    if (index > end) {
      pieces.push({ text: text.slice(end, index), isHidden: false });
    }
    const code = character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0");
    pieces.push({ text: `U+${code}`, isHidden: true });
    end = index + character.length;
  }
  if (end < text.length) {
    pieces.push({ text: text.slice(end), isHidden: false });
  }
  return pieces;
}

export const getPieceText = (piece: Inline[number]) =>
  typeof piece === "string"
    ? piece
    : "name" in piece
      ? piece.name
      : "table" in piece
        ? piece.table
        : piece.code;

/** For a screen reader, which skips the names of tables in the phone app. */
export const getSpokenText = (text: Inline) =>
  text
    .flatMap((piece) => splitHidden(getPieceText(piece), { keepLines: true }))
    .map((piece) => (piece.isHidden ? ` ${piece.text} ` : piece.text))
    .join("");

type Size = { lines: number; characters: number };

const FIRST_PART: Size = { lines: 6, characters: 600 };
/** iOS draws nothing at all for a text that is too high. */
const NEXT_PART: Size = { lines: 50, characters: 2_000 };

export function takePart(text: string, { lines, characters }: Size): string {
  const end = text.split("\n", lines).join("\n").length + 1;
  if (end <= characters || text.length <= characters) {
    return text.slice(0, end);
  }
  const lastLine = text.lastIndexOf("\n", characters - 1);
  if (lastLine !== -1) {
    return text.slice(0, lastLine + 1);
  }
  // Not between the halves of one character.
  const isSplit = /[\uD800-\uDBFF]/.test(text.charAt(characters - 1));
  return text.slice(0, characters + (isSplit ? 1 : 0));
}

/** The first part is short, so that the user can open the rest. */
export function splitLongText(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  do {
    const part = takePart(rest, parts.length === 0 ? FIRST_PART : NEXT_PART);
    parts.push(part);
    rest = rest.slice(part.length);
  } while (rest.length > 0);
  return parts;
}

export function describeRest(
  parts: readonly string[],
  kind: "more" | "unchanged" = "more",
): string {
  const rest = parts.join("").replace(/\n$/, "");
  const lines = rest.split("\n").length;
  return lines > 1 ? `Show ${lines} ${kind} lines` : `Show ${rest.length} ${kind} characters`;
}

const ACRONYMS = new Set(["html", "id", "url"]);

function toWords(identifier: string, separator: RegExp): string {
  const text = identifier
    .split(separator)
    .filter((word) => word !== "")
    .map((word) => (ACRONYMS.has(word) ? word.toUpperCase() : word))
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Turns the name of a table, column or app, such as `tracking_url`, into words. */
export const toReadableName = (identifier: string): string => toWords(identifier, /[_-]/);

const PLAIN_NAME = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

const SIMPLE_NAME = /^[\w-]+$/;

/**
 * In words too, but names that differ never look the same, for what the user approves. So `Title` is
 * in quotes, because `title` looks like that in words.
 */
export function toClearName(name: string): string {
  if (PLAIN_NAME.test(name)) {
    return toWords(name, /_/);
  }
  const isClear = SIMPLE_NAME.test(name) && toWords(name.toLowerCase(), /_/) !== name;
  return isClear ? name : JSON.stringify(name);
}

/** Also finds the plural, and the name in words: `phone_call` in "Phone calls". */
const toTablePattern = (table: string) =>
  `${table.replaceAll("_", "[ _]").replace(/y$/, "(?:y|ie)")}(?:e?s)?`;

/** Finds the names of tables in a text that the AI wrote, and changes nothing in it. */
export function markTables(text: string, tables: readonly string[]): Inline {
  if (tables.length === 0) {
    return [text];
  }
  // The longest first, so that `order` does not take a part of `order_line`.
  // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
  const names = [...tables].sort((a, b) => b.length - a.length).map((name) => toTablePattern(name));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(${names.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  // With one group in the pattern, every second piece is a name.
  return text
    .split(pattern)
    .map((piece, index) => (index % 2 === 0 ? piece : { table: piece }))
    .filter((piece) => piece !== "");
}
