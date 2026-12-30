import { and, asc, eq, gt, isNotNull } from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks, sessions } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { getLastUse } from "./sessions.ts";

/** By the ID of a member: when they last used a device, and until when an unused invite works. */
export const listGuestAccess = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  // The latest comes last, and is the one that a map keeps.
  const [open, invites] = yield* query((db) =>
    db.batch([
      db
        .select({ memberId: sessions.memberId, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(and(isNotNull(sessions.memberId), gt(sessions.expiresAt, now)))
        .orderBy(asc(sessions.expiresAt)),
      db
        .select({ memberId: oneTimeLinks.memberId, expiresAt: oneTimeLinks.expiresAt })
        .from(oneTimeLinks)
        .where(and(isNotNull(oneTimeLinks.memberId), gt(oneTimeLinks.expiresAt, now)))
        .orderBy(asc(oneTimeLinks.expiresAt)),
    ]),
  );
  return {
    lastUsedAt: new Map(open.map((row) => [row.memberId, getLastUse(row.expiresAt)])),
    invitedUntil: new Map(invites.map((row) => [row.memberId, row.expiresAt])),
  };
});

/** That were not used yet. */
export const withdrawInvites = (memberId: string) =>
  query((db) => db.delete(oneTimeLinks).where(eq(oneTimeLinks.memberId, memberId)));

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
