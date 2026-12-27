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
    server: { type: "token", origin: `https://${HOST}:8443`, token: null },
    token: TOKEN,
  });
});

const ID = "s".repeat(43);
const KEY = "k".repeat(43);
const DEVICE = "d".repeat(43);

it("reads a link for a server behind the relay", () => {
  const link = `clanki://connect?relay=connect.example&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`;
  expect(parsePairingLink(link)).toStrictEqual({
    server: {
      type: "relay",
      relay: "connect.example",
      serverId: ID,
      serverKey: KEY,
      deviceToken: DEVICE,
      token: null,
    },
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
  `clanki://connect#${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=short#${DEVICE}.${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=${KEY}#${TOKEN}`,
  `clanki://connect?relay=connect.example/x&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
  `clanki://other?relay=connect.example&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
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
    expect(parsePairingLink(local)).toMatchObject({
      server: { origin: "http://127.0.0.1:4310" },
    });
    expect(getProblem(`http://${HOST}/connect#${TOKEN}`)).toMatch(/not secure/);
    expect(getProblem(`http://127.0.0.1.evil.example/connect#${TOKEN}`)).toMatch(/not secure/);
  });
});
