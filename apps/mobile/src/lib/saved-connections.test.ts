import { expect, it } from "vite-plus/test";

import { formatConnections, parseConnections, parseOnlySession } from "./saved-connections.ts";

const own = { type: "token", origin: "https://mac.example", token: "a.b" } as const;
const space = {
  type: "relay",
  relay: "relay.example",
  serverId: "server",
  serverKey: "key",
  deviceToken: "device",
  token: "c.d",
  space: "Our home",
} as const;

it("keeps the connections and their order", () => {
  const saved = [
    { id: "2", session: space },
    { id: "1", session: own },
  ];
  expect(parseConnections(formatConnections(saved))).toStrictEqual(saved);
  expect(parseOnlySession(formatConnections(saved))).toBeNull();
});

it.each([
  ["a space", space, space],
  ["a Clanki", own, own],
  ["a Clanki from before there were types", { origin: own.origin, token: own.token }, own],
])("takes %s that an older version of the app saved", (_, saved, session) => {
  expect(parseOnlySession(JSON.stringify(saved))).toStrictEqual(session);
});

it.each(["", "[", "[{}]"])("has no connections in %j", (text) => {
  expect(parseOnlySession(text)).toBeNull();
  expect(parseConnections(text)).toStrictEqual([]);
});
