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

/** In words too, but names that differ never look the same, for what the user approves. */
export const toClearName = (name: string): string =>
  PLAIN_NAME.test(name) ? toWords(name, /_/) : JSON.stringify(name);
