const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * GitHub gives the notes of a release as HTML. The page gets only their text, so that nothing from
 * outside is ever shown as HTML. What is bold stays so, as `**bold**`.
 */
export function readReleaseNotes(html: string): string | null {
  const text = html
    // As in HTML, where the end of a line is only a space.
    .replaceAll(/\s+/g, " ")
    .replaceAll(/<li[^>]*>/gi, "• ")
    .replaceAll(/<\/?(strong|b)>/gi, "**")
    .replaceAll(/<br\s*\/?>|<\/(li|div|tr)>/gi, "\n")
    .replaceAll(/<\/(p|h[1-6]|ul|ol|pre|blockquote)>/gi, "\n\n")
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
      if (name.startsWith("#")) {
        const isHex = name[1]?.toLowerCase() === "x";
        const code = Number.parseInt(name.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        return Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return ENTITIES[name.toLowerCase()] ?? entity;
    })
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
  return text === "" ? null : text;
}
