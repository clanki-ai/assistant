/** Characters that change how a text looks without being seen: they hide, break lines or reorder. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?! )\p{Zs}/gu;

/** Shows each of them as its code, for text that the user has to judge. */
export function showHidden(text: string): string {
  return text.replaceAll(HIDDEN, (character) => {
    const code = character.codePointAt(0)?.toString(16).padStart(4, "0") ?? "";
    return code.length > 4 ? String.raw`\u{${code}}` : String.raw`\u${code}`;
  });
}

/** iOS draws nothing at all for a text that is too high, so long lines are cut into pieces. */
const PIECES = /.{1,1000}/gsu;
const MAX_LENGTH = 20_000;
const MAX_LINES = 500;

/** The number tells a real line from text that only looks like one. */
type InputLine = { number: number; pieces: string[] };

/** The input of a tool as numbered lines. Null when it is too long to check on a phone. */
export function toInputLines(input: unknown): InputLine[] | null {
  const lines = JSON.stringify(input ?? null, null, 2).split("\n");
  if (lines.length > MAX_LINES || lines.join("").length > MAX_LENGTH) {
    return null;
  }
  return lines.map((line, index) => ({
    number: index + 1,
    pieces: showHidden(line).match(PIECES) ?? [],
  }));
}
