import { and, eq, gt, isNotNull } from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { MAX_DEVICES } from "@clanki/contracts/connect/relay";
import { appSettings, oneTimeLinks, sessions } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const isSetting = eq(appSettings.name, "connect");

export const isConnectOn = Effect.map(
  query((db) => db.$count(appSettings, isSetting)),
  (count) => count > 0,
);

export const saveConnect = (isOn: boolean) =>
  query(async (db) =>
    isOn
      ? db.insert(appSettings).values({ name: "connect", value: "on" }).onConflictDoNothing()
      : db.delete(appSettings).where(isSetting),
  );

const LIMIT = "connect-max-devices";

/** What the relay said last. Kept, because `clanki link --connect` is another process. */
export const readMaxDevices = Effect.map(
  query((db) => db.select().from(appSettings).where(eq(appSettings.name, LIMIT))),
  (rows) => (rows[0] ? Number(rows[0].value) : MAX_DEVICES),
);

export const saveMaxDevices = (count: number) =>
  query((db) =>
    db
      .insert(appSettings)
      .values({ name: LIMIT, value: String(count) })
      .onConflictDoUpdate({ target: appSettings.name, set: { value: String(count) } }),
  );

/**
 * The hashes of the tokens that the relay lets through: of open sessions and of unused links. Those
 * used last come first, because a relay can allow fewer than there are.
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
