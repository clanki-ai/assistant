import { and, eq, gt, isNull, lte } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

/** Long enough to send a link to another device. Not longer, because others can see it on screen. */
const LINK_LIFETIME_MINUTES = 10;
/** Long, because the owner sends it to someone else. */
const INVITE_LIFETIME_MINUTES = 24 * 60;

export type Redeemed = Pick<typeof oneTimeLinks.$inferSelect, "relayDevice" | "memberId">;

const saveOneTimeToken = Effect.fnUntraced(function* (
  lifetimeMinutes: number,
  { relayDevice, memberId }: Redeemed,
) {
  const token = createToken();
  const now = yield* Clock.currentTimeMillis;
  const expiresAt = new Date(now + lifetimeMinutes * 60_000);
  yield* query((db) =>
    db.batch([
      db.delete(oneTimeLinks).where(lte(oneTimeLinks.expiresAt, new Date(now))),
      db.insert(oneTimeLinks).values({
        id: token.id,
        secretHash: hashSecret(token.secret),
        expiresAt,
        relayDevice,
        memberId,
      }),
    ]),
  );
  return { id: token.id, token: formatToken(token), expiresAt };
});

/**
 * For a link through Connect, which opens a session of the owner, or of `memberId` when that is given.
 * `relayDevice` is what the relay knows the device by that will use the token.
 */
export const createConnectToken = (redeemed: { relayDevice: string; memberId: string | null }) =>
  saveOneTimeToken(
    redeemed.memberId === null ? LINK_LIFETIME_MINUTES : INVITE_LIFETIME_MINUTES,
    redeemed,
  );

/** Browsers send what is behind the `#` to no server, so the token is in no log or `Referer`. */
export const createOneTimeLink = Effect.fnUntraced(function* (baseUrl: string) {
  const { id, token, expiresAt } = yield* saveOneTimeToken(LINK_LIFETIME_MINUTES, {
    relayDevice: null,
    memberId: null,
  });
  const link = new URL("/connect", baseUrl);
  link.hash = token;
  return { id, href: link.href, expiresAt };
});

export const deleteLink = (id: string) =>
  query((db) => db.delete(oneTimeLinks).where(eq(oneTimeLinks.id, id)));

/**
 * While the server was down, another program could take its address and receive a link. Not that of
 * a member, which goes through Connect to whoever has the key of this server.
 */
export const deleteUnusedLinks = query((db) =>
  db.delete(oneTimeLinks).where(isNull(oneTimeLinks.memberId)),
);

/** Null when the link cannot be used. */
export const redeemLink = Effect.fnUntraced(function* (text: string) {
  const token = parseToken(text);
  if (!token) {
    return null;
  }

  const now = new Date(yield* Clock.currentTimeMillis);
  const isUsable = and(eq(oneTimeLinks.id, token.id), gt(oneTimeLinks.expiresAt, now));
  const link = (yield* query((db) => db.select().from(oneTimeLinks).where(isUsable))).at(0);
  if (!link || !matchesHash(token.secret, link.secretHash)) {
    return null;
  }
  // Of several simultaneous attempts, only one deletes the row.
  const used = yield* query((db) =>
    db
      .delete(oneTimeLinks)
      .where(isUsable)
      .returning({ relayDevice: oneTimeLinks.relayDevice, memberId: oneTimeLinks.memberId }),
  );
  return used.at(0) ?? null;
});
