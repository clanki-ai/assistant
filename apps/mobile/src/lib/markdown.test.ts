import { expect, it } from "vite-plus/test";

import { toSafeLink } from "./markdown.ts";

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
