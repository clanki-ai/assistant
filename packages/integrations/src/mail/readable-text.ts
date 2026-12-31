import { compile, type FormatCallback } from "html-to-text";

/** Far above real mail. The parser blocks the server for too long when much more is nested. */
const MAX_LENGTH = 200_000;
const MAX_DEPTH = 500;

/** What a reader does not see. A stranger could put instructions for the AI there. */
const HIDDEN = [
  "title",
  "[hidden]",
  'img[width="1"]',
  'img[height="1"]',
  ...["display:none", "visibility:hidden", "opacity:0;", "font-size:0;", "font-size:1px"].flatMap(
    (style) => [`[style*="${style}" i]`, `[style*="${style.replace(":", ": ")}" i]`],
  ),
  ...["max-height:0", "max-height: 0"].map((style) => `[style*="${style}" i]`),
];

const formatCell: FormatCallback = (cell, walk, builder) => {
  walk(cell.children, builder);
  builder.addInline(" ");
};
/** The formatter of the package puts the address of a link right behind an alt text, without brackets. */
const formatImage: FormatCallback = (image, _, builder) => {
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- the package gives them no type
  const { alt = "" }: { alt?: string } = image.attribs;
  builder.addInline(alt);
};

const convert = compile({
  wordwrap: false,
  limits: { maxDepth: MAX_DEPTH },
  formatters: { cell: formatCell, alt: formatImage },
  selectors: [
    { selector: "a", options: { linkBrackets: ["(", ")"], hideLinkHrefIfSameAsText: true } },
    { selector: "img", format: "alt" },
    { selector: "tr", format: "block", options: { leadingLineBreaks: 1, trailingLineBreaks: 1 } },
    { selector: "td", format: "cell" },
    { selector: "th", format: "cell" },
    ...["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({
      selector,
      options: { uppercase: false },
    })),
    ...HIDDEN.map((selector) => ({ selector, format: "skip" })),
  ],
});

/** Characters that take no space, which newsletters use to fill the preview. */
const INVISIBLE = /\u034F|[\u00AD\u200B-\u200F\u2060\uFEFF]/g;

/** What a reader sees of a mail in HTML, with the address of each link after its text. */
export const readHtml = (html: string): string =>
  convert(html.slice(0, MAX_LENGTH))
    .replaceAll(INVISIBLE, "")
    .replaceAll(/[^\S\n]+/g, " ")
    .replaceAll(/ ?\n ?/g, "\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
