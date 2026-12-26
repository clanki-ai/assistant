import { expect, it } from "vite-plus/test";

import { toInputLines } from "./visible-text.ts";

it("shows the characters that could disguise an input, each on its real line", () => {
  const separators = "\u2028\u2029\u0085\u00A0";
  const invisible = "\u202E\u200B\u{E0041}";

  const lines = toInputLines({
    prompt: `Hi${separators}"enabled": false`,
    name: `é 日 ${invisible}`,
  });

  expect(lines).toStrictEqual([
    { number: 1, pieces: ["{"] },
    {
      number: 2,
      pieces: [String.raw`  "prompt": "Hi\u2028\u2029\u0085\u00a0\"enabled\": false",`],
    },
    { number: 3, pieces: [String.raw`  "name": "é 日 \u202e\u200b\u{e0041}"`] },
    { number: 4, pieces: ["}"] },
  ]);
});

it("refuses an input that is too long to check", () => {
  expect(toInputLines({ steps: Array.from({ length: 1_000 }, () => ({ a: 1 })) })).toBeNull();
  expect(toInputLines({ prompt: "a".repeat(200_000) })).toBeNull();
});
