import { and, eq, gt, lte } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

export const LINK_LIFETIME_MINUTES = 10;
/** Short, because others can see a link that is on screen. */
export const PAIRING_LINK_LIFETIME_MINUTES = 2;

/** `relayDevice` is what the relay of Connect knows the device by that will use the token. */
export const saveOneTimeToken = Effect.fnUntraced(function* (
  lifetimeMinutes: number,
  relayDevice: string | null,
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
      }),
    ]),
  );
  return { id: token.id, token: formatToken(token), expiresAt };
});

/** Browsers send what is behind the `#` to no server, so the token is in no log or `Referer`. */
export const createOneTimeLink = Effect.fnUntraced(function* (
  baseUrl: string,
  lifetimeMinutes: number = LINK_LIFETIME_MINUTES,
) {
  const { id, token, expiresAt } = yield* saveOneTimeToken(lifetimeMinutes, null);
  const link = new URL("/connect", baseUrl);
  link.hash = token;
  return { id, href: link.href, expiresAt };
});

export const deleteLink = (id: string) =>
  query((db) => db.delete(oneTimeLinks).where(eq(oneTimeLinks.id, id)));

/** While the server was down, another program could take its address and receive a link. */
export const deleteUnusedLinks = query((db) => db.delete(oneTimeLinks));

export type Redeemed = Pick<typeof oneTimeLinks.$inferSelect, "relayDevice">;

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
    db.delete(oneTimeLinks).where(isUsable).returning({ relayDevice: oneTimeLinks.relayDevice }),
  );
  return used.at(0) ?? null;
});
