import { expect, it } from "vite-plus/test";

import { findDefinitions, parseMarkdown, toSafeLink } from "./markdown.ts";

it.each([
  ["https://example.com/a?b=c", "https://example.com/a?b=c"],
  ["mailto:ada@example.com", "mailto:ada@example.com"],
  ["javascript:alert(1)", null],
  ["ai.clanki.app://settings", null],
  ["file:///etc/passwd", null],
  ["tel:+3112345678", null],
  ["/api/chats", null],
])("opens %s only when it is a web page or a mail", (address, link) => {
  expect(toSafeLink(address)).toBe(link);
});

it.each([
  ["quotes", `${">".repeat(1_000)} x`],
  ["lists", `${"- ".repeat(1_000)}x`],
  ["images", `${"![".repeat(1_500)}x${"](b)".repeat(1_500)}`],
  ["emphasis", `${"*a ".repeat(500)}x${" b*".repeat(500)}`],
])("leaves %s within hundreds of others as they are", (_name, text) => {
  expect(parseMarkdown(text).children).toStrictEqual([
    { type: "paragraph", children: [{ type: "text", value: text }] },
  ]);
});

it("finds the first address of every link that has it elsewhere", () => {
  const text = "[docs][Docs]\n\n> [docs]: https://example.com/a\n\n[docs]: https://example.com/b";
  expect(findDefinitions(parseMarkdown(text))).toStrictEqual(
    new Map([["docs", "https://example.com/a"]]),
  );
});

it("still reads an ordinary long answer", () => {
  const text =
    "- a [link](https://example.com) in **a list**\n  - with > and [brackets]\n\n".repeat(500);
  expect(parseMarkdown(text).children[0]).toMatchObject({ type: "list" });
});
