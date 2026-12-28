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

it("reads the name of the space from the link of a guest", () => {
  const link = `clanki://connect?relay=connect.example&server=${ID}&key=${KEY}&space=Our+home#${DEVICE}.${TOKEN}`;
  expect(parsePairingLink(link, false)).toMatchObject({ server: { space: "Our home" } });
});

it.each([
  "",
  "hello",
  `https://${HOST}/connect`,
  `https://${HOST}/connect#short`,
  `https://${HOST}/other#${TOKEN}`,
  `https://${HOST}@evil.example/connect#${TOKEN}`,
  `clanki://connect#${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=short#${DEVICE}.${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=${KEY}#${TOKEN}`,
  `clanki://connect?relay=connect.example/x&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
  `clanki://connect?relay=connect.example&server=${ID}&key=${KEY}&space=#${DEVICE}.${TOKEN}`,
  `clanki://other?relay=connect.example&server=${ID}&key=${KEY}#${DEVICE}.${TOKEN}`,
])("refuses %j", (text) => {
  expect(parsePairingLink(text, true)).toBe("not-a-link");
});

it("takes a link without https only in development, and only of this computer", () => {
  expect(parsePairingLink(LOCAL, true)).toMatchObject({
    server: { origin: "http://127.0.0.1:4310" },
  });
  expect(parsePairingLink(LOCAL, false)).toBe("not-secure");
  for (const origin of [`http://${HOST}`, "http://127.0.0.1.evil.example", `ftp://${HOST}`]) {
    expect(parsePairingLink(`${origin}/connect#${TOKEN}`, true)).toBe("not-secure");
  }
});
