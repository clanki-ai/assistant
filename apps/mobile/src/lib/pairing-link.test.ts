import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { parsePairingLink } from "./pairing-link.ts";

const TOKEN = `${"a".repeat(22)}.${"b".repeat(43)}`;
const HOST = "mac.example.ts.net";

function getProblem(text: string): string | null {
  const link = parsePairingLink(text);
  return link instanceof Error ? link.message : null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads the server and the token, also with spaces around the link", () => {
  expect(parsePairingLink(` https://${HOST}:8443/connect#${TOKEN}\n`)).toStrictEqual({
    origin: `https://${HOST}:8443`,
    token: TOKEN,
  });
});

it.each([
  "",
  "hello",
  `https://${HOST}/connect`,
  `https://${HOST}/connect#short`,
  `https://${HOST}/other#${TOKEN}`,
  `https://${HOST}@evil.example/connect#${TOKEN}`,
  `clanki://${HOST}/other#${TOKEN}`,
])("refuses %j, which does not connect a phone", (text) => {
  expect(getProblem(text)).toMatch(/This is not a link that connects a phone/);
});

describe("a link without https", () => {
  const local = `http://127.0.0.1:4310/connect#${TOKEN}`;

  it.each([local, `http://${HOST}/connect#${TOKEN}`, `ftp://${HOST}/connect#${TOKEN}`])(
    "is refused in a release build: %s",
    (text) => {
      expect(getProblem(text)).toMatch(/This link is not secure/);
    },
  );

  it("works in a development build, but only on this computer", () => {
    vi.stubGlobal("__DEV__", true);
    expect(parsePairingLink(local)).toMatchObject({ origin: "http://127.0.0.1:4310" });
    expect(getProblem(`http://${HOST}/connect#${TOKEN}`)).toMatch(/not secure/);
    expect(getProblem(`http://127.0.0.1.evil.example/connect#${TOKEN}`)).toMatch(/not secure/);
  });
});
