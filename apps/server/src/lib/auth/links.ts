import { and, eq, gt, lte } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks } from "@clanki/db/auth-schema";
import { query } from "@clanki/db/service";

import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

export const LINK_LIFETIME_MINUTES = 10;
/** Of a link that is on screen, where others can see it. */
export const PAIRING_LINK_LIFETIME_MINUTES = 2;

/**
 * Creates a link that opens one session. The token is behind the `#`, which browsers send to no
 * server, so it is in no request log or `Referer`. Whoever can write to the database may do this.
 */
export const createOneTimeLink = Effect.fnUntraced(function* (
  baseUrl: string,
  lifetimeMinutes = LINK_LIFETIME_MINUTES,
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
      }),
    ]),
  );

  const link = new URL("/connect", baseUrl);
  link.hash = formatToken(token);
  return { id: token.id, href: link.href, expiresAt };
});

export const deleteLink = (id: string) =>
  Effect.asVoid(query((db) => db.delete(oneTimeLinks).where(eq(oneTimeLinks.id, id))));

/**
 * Makes all links worthless. While the server was down, another program could take its address and
 * receive one. The server calls this at its start, before it answers anything.
 */
export const deleteUnusedLinks = Effect.asVoid(query((db) => db.delete(oneTimeLinks)));

/** Whether the token is of a link that still works. It no longer does after this. */
export const redeemLink = Effect.fnUntraced(function* (text: string) {
  const token = parseToken(text);
  if (!token) {
    return false;
  }

  const now = new Date(yield* Clock.currentTimeMillis);
  const isUsable = and(eq(oneTimeLinks.id, token.id), gt(oneTimeLinks.expiresAt, now));
  const link = (yield* query((db) => db.select().from(oneTimeLinks).where(isUsable))).at(0);
  if (!link || !matchesHash(token.secret, link.secretHash)) {
    return false;
  }
  // Of several simultaneous attempts, only one deletes the row.
  const used = yield* query((db) =>
    db.delete(oneTimeLinks).where(isUsable).returning({ id: oneTimeLinks.id }),
  );
  return used.length === 1;
});
