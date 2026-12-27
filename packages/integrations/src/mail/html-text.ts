/** Elements whose content is not text for the reader. */
const HIDDEN_ELEMENTS = new Set(["head", "script", "style", "title", "template"]);
const MAX_INPUT_LENGTH = 512 * 1024;
/** Any other `<` is text, as in a browser. */
const TAG_START = /<[a-z/!?]/i;

const ENTITIES: Partial<Record<string, string>> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
  bull: "\u2022",
  copy: "\u00A9",
  euro: "\u20AC",
  hellip: "\u2026",
  ldquo: "\u201C",
  lsquo: "\u2018",
  mdash: "\u2014",
  middot: "\u00B7",
  ndash: "\u2013",
  rdquo: "\u201D",
  reg: "\u00AE",
  rsquo: "\u2019",
  shy: "\u00AD",
  trade: "\u2122",
  zwj: "\u200D",
  zwnj: "\u200C",
};

function decodeEntity(entity: string, name: string): string {
  if (!name.startsWith("#")) {
    return ENTITIES[name.toLowerCase()] ?? entity;
  }
  const isHex = /^#x/i.test(name);
  const code = Number.parseInt(name.slice(isHex ? 2 : 1), isHex ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

/**
 * Returns about the first `length` characters of the text in HTML, for a preview. The result is
 * plain text that may contain anything, also tags, so it is not a way to make HTML safe. It reads
 * the HTML once from start to end, however broken that is.
 */
export function previewHtml(html: string, length: number): string {
  const input = html.slice(0, MAX_INPUT_LENGTH);
  const lower = input.toLowerCase();
  let text = "";
  let position = 0;

  while (position < input.length && text.length < length) {
    const found = input.slice(position).search(TAG_START);
    const tag = found === -1 ? -1 : position + found;
    if (tag !== position) {
      const end = tag === -1 ? input.length : tag;
      text += input.slice(position, Math.min(end, position + length)).trimStart();
      position = end;
      continue;
    }

    const isComment = input.startsWith("<!--", tag);
    const name = /^<([a-z]+)/.exec(lower.slice(tag, tag + 12))?.[1] ?? "";
    const closing = isComment ? "-->" : HIDDEN_ELEMENTS.has(name) ? `</${name}` : ">";
    const closed = lower.indexOf(closing, tag);
    // What never closes hides the rest, as in a browser.
    position = closed === -1 ? input.length : closed + closing.length;
    text += " ";
    if (closed !== -1 && closing.startsWith("</")) {
      const end = input.indexOf(">", position);
      position = end === -1 ? input.length : end + 1;
    }
  }
  return text.replaceAll(/&(#x?[\da-f]{1,6}|[a-z]{1,8});/gi, decodeEntity);
}
