import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { parsePairingLink } from "./pairing-link.ts";

const TOKEN = `${"a".repeat(22)}.${"b".repeat(43)}`;
const HOST = "mac.example.ts.net";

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
  expect(() => parsePairingLink(text)).toThrow(/^This is not a link that connects a phone/);
});

describe("a link without https", () => {
  const local = `http://127.0.0.1:4310/connect#${TOKEN}`;

  it.each([local, `http://${HOST}/connect#${TOKEN}`, `ftp://${HOST}/connect#${TOKEN}`])(
    "is refused in a release build: %s",
    (text) => {
      expect(() => parsePairingLink(text)).toThrow(/^This link is not secure/);
    },
  );

  it("works in a development build, but only on this computer", () => {
    vi.stubGlobal("__DEV__", true);
    expect(parsePairingLink(local).origin).toBe("http://127.0.0.1:4310");
    expect(() => parsePairingLink(`http://${HOST}/connect#${TOKEN}`)).toThrow(/not secure/);
    expect(() => parsePairingLink(`http://127.0.0.1.evil.example/connect#${TOKEN}`)).toThrow(
      /not secure/,
    );
  });
});
