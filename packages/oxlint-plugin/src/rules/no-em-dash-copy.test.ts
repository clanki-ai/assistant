import { ruleTester } from "../testing/rule-tester.ts";
import { noEmDashCopy } from "./no-em-dash-copy.ts";

// Escaped, so that this file does not break the rule it tests.
const dash = "\u2014";

ruleTester.run("no-em-dash-copy", noEmDashCopy, {
  valid: [
    `// A comment may use one ${dash} like this.\nconst a = 'plain';`,
    `const empty = '${dash}';`,
    { filename: "a.tsx", code: `const cell = <td> ${dash} </td>;` },
  ],
  invalid: [
    { code: `const a = 'Thanks ${dash} we got it.';`, errors: 1 },
    { code: `const a = \`Hi ${dash} \${name}\`;`, errors: 1 },
    { filename: "a.tsx", code: `const p = <p>Saved ${dash} for now</p>;`, errors: 1 },
  ],
});
