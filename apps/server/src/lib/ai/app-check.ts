type Rule = {
  /** For the writer: what is refused, and what to do instead. */
  refuses: string;
  patterns: RegExp[];
};

/** Not followed by a literal "#…", which stays on the page, or the ? of a query. */
const ELSEWHERE = String.raw`(?!\s|["'\x60]#|\?)`;

const RULES: Rule[] = [
  {
    refuses: "WebRTC (RTCPeerConnection). It can send data out. No app needs it, so leave it out.",
    patterns: [/\b(?:webkit|moz)?RTCPeerConnection\b/],
  },
  {
    refuses:
      "A <link> element, in the HTML or made by code, a rel of preconnect or dns-prefetch, or speculation rules. A page can load nothing, so leave it out.",
    patterns: [
      /<link\s+[\w-]+\s*=/i,
      /\bcreateElement(?:NS)?\([^)]*["'`]link["'`]/i,
      /(["'`])(?:(?:preconnect|dns-prefetch)\s*)+\1/,
      /\btype\s*[=:]\s*["'`]?speculationrules\b/i,
    ],
  },
  {
    refuses:
      'A link to an address: an href, in the HTML or set by code, that does not begin with a literal "#". Show an address as text instead.',
    patterns: [
      /<a(?:rea)?\s(?:[^>]*\s)?(?:xlink:)?href\s*=\s*["']?(?!["'\s#])/i,
      new RegExp(String.raw`[\w$]*\.href\s*=(?!=)\s*${ELSEWHERE}`),
      new RegExp(
        String.raw`\bsetAttribute(?:NS)?\((?:[^,()]*,)?\s*["'\x60](?:xlink:)?href["'\x60]\s*,\s*${ELSEWHERE}`,
      ),
      // The attributes for a new element, as an object.
      new RegExp(
        String.raw`(?:\bObject\.assign\([^{}]*|["'\x60]a["'\x60]\s*,\s*)\{[^{}]*?\bhref["']?\s*(?:[,}]|:\s*${ELSEWHERE})`,
      ),
    ],
  },
  {
    refuses:
      'Text that becomes HTML or code, because a value from the data could then run: innerHTML and outerHTML (except innerHTML = "" to empty an element), insertAdjacentHTML, setHTMLUnsafe, parseHTMLUnsafe, createContextualFragment, DOMParser, document.write, srcdoc, a script element made by code, eval and new Function. Make elements with document.createElement and set their textContent.',
    patterns: [
      /\b(?:inner|outer)HTML["'`]?\]?\s*(?:\+?=(?!=)|:)(?!\s*(?:""|''|``))/,
      /\b(?:insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment)\s*\(/,
      /\bnew\s+DOMParser\b/,
      /\bdocument\s*\.\s*write(?:ln)?\s*\(/,
      /\bsrcdoc\b/i,
      /\bcreateElement(?:NS)?\([^)]*["'`]script["'`]/i,
      /\beval\s*\(/,
      /\bnew\s+Function\s*\(/,
    ],
  },
];

/** For the writer, so that it does not have to find out. */
export const REFUSED = RULES.map(({ refuses }) => `- ${refuses}`).join("\n");

const MAX_SHOWN = 80;

/**
 * What can send data out past the sandbox (issue #362), and text that runs as code, in their ordinary
 * spellings. It must not refuse ordinary pages. What the sandbox stops, such as requests, forms and
 * navigation, and pages that hide what they do, are for the AI that looks at the page next.
 */
export function findForbidden(source: string): string[] {
  return RULES.flatMap(({ refuses, patterns }) => {
    const match = patterns.map((pattern) => pattern.exec(source)).find((found) => found !== null);
    if (!match) {
      return [];
    }
    const shown = source.slice(match.index, match.index + MAX_SHOWN).replaceAll(/\s+/g, " ");
    return [`${refuses} Found: ${shown}`];
  });
}
