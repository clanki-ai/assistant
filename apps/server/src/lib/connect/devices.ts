import { and, eq, gt, isNotNull } from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { appSettings, oneTimeLinks, sessions } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const isSetting = eq(appSettings.name, "connect");

export const isConnectOn = Effect.map(
  query((db) => db.$count(appSettings, isSetting)),
  (count) => count > 0,
);

export const saveConnect = (isOn: boolean) =>
  query(async (db) => {
    await (isOn
      ? db.insert(appSettings).values({ name: "connect", value: "on" }).onConflictDoNothing()
      : db.delete(appSettings).where(isSetting));
    announce([topics.connect]);
  });

/**
 * The hashes of the tokens that the relay lets through: of open sessions and of unused links. Those
 * used last come first, because the relay can allow fewer than there are.
 */
export const listRelayDevices = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const rows = yield* query((db) =>
    union(
      db
        .select({ device: sessions.relayDevice, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(and(isNotNull(sessions.relayDevice), gt(sessions.expiresAt, now))),
      db
        .select({ device: oneTimeLinks.relayDevice, expiresAt: oneTimeLinks.expiresAt })
        .from(oneTimeLinks)
        .where(and(isNotNull(oneTimeLinks.relayDevice), gt(oneTimeLinks.expiresAt, now))),
    ),
  );
  return rows
    .toSorted((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())
    .flatMap(({ device }) => device ?? []);
});
