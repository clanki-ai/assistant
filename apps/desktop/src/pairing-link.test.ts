import { expect, it } from "vite-plus/test";

import { parsePairingLink } from "./pairing-link.ts";

const TOKEN = `${"a".repeat(22)}.${"b".repeat(43)}`;
const HOST = "mac.example.ts.net";
const ID = "s".repeat(43);
const KEY = "k".repeat(43);
const DEVICE = "d".repeat(43);
const LOCAL = `http://127.0.0.1:4310/connect#${TOKEN}`;

it("reads a direct link, also with spaces around it", () => {
  expect(parsePairingLink(` https://${HOST}:8443/connect#${TOKEN}\n`, false)).toStrictEqual({
    server: { type: "token", origin: `https://${HOST}:8443`, token: null },
    token: TOKEN,
  });
});

it("reads a link for a server behind the relay", () => {
  const link = `clanki://connect?relay=127.0.0.1%3A8787&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`;
  expect(parsePairingLink(link, false)).toStrictEqual({
    server: {
      type: "relay",
      relay: "127.0.0.1:8787",
      serverId: ID,
      serverKey: KEY,
      deviceToken: DEVICE,
      token: null,
    },
    token: TOKEN,
  });
});

function getProblem(text: string, allowLocal: boolean): string | null {
  const link = parsePairingLink(text, allowLocal);
  return link instanceof Error ? link.message : null;
}

it.each([
  "",
  `https://${HOST}/connect`,
  `https://${HOST}/other#${TOKEN}`,
  `https://${HOST}@evil.example/connect#${TOKEN}`,
  `clanki://connect#${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=short#${DEVICE}.${TOKEN}`,
  `clanki://connect?relay=connect.example/x&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
  `clanki://other?relay=connect.example&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
])("refuses %j", (text) => {
  expect(getProblem(text, true)).toMatch(/not a link that connects a computer/);
});

it("takes a link without https only in development, and only of this computer", () => {
  expect(getProblem(LOCAL, true)).toBeNull();
  expect(getProblem(LOCAL, false)).toMatch(/not secure/);
  expect(getProblem(`http://${HOST}/connect#${TOKEN}`, true)).toMatch(/not secure/);
});
