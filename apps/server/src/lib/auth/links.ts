import { and, eq, gt, lte } from "drizzle-orm";

import { oneTimeLinks } from "@clanki/db/auth-schema";
import type { Database } from "@clanki/db";

import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

export const LINK_LIFETIME_MINUTES = 10;
/** Of a link that is on screen, where others can see it. */
export const PAIRING_LINK_LIFETIME_MINUTES = 2;

/**
 * Creates a link that opens one session. The token is behind the `#`, which browsers send to no
 * server, so it is in no request log or `Referer`. Whoever can write to the database may do this.
 */
export async function createOneTimeLink(
  db: Database,
  baseUrl: string,
  lifetimeMinutes = LINK_LIFETIME_MINUTES,
): Promise<{ id: string; href: string; expiresAt: Date }> {
  const token = createToken();
  const now = Date.now();
  const expiresAt = new Date(now + lifetimeMinutes * 60_000);
  await db.batch([
    db.delete(oneTimeLinks).where(lte(oneTimeLinks.expiresAt, new Date(now))),
    db.insert(oneTimeLinks).values({
      id: token.id,
      secretHash: hashSecret(token.secret),
      expiresAt,
    }),
  ]);

  const link = new URL("/connect", baseUrl);
  link.hash = formatToken(token);
  return { id: token.id, href: link.href, expiresAt };
}

export async function deleteLink(db: Database, id: string): Promise<void> {
  await db.delete(oneTimeLinks).where(eq(oneTimeLinks.id, id));
}

/**
 * Makes all links worthless. While the server was down, another program could take its address and
 * receive one. The server calls this at its start, before it answers anything.
 */
export async function deleteUnusedLinks(db: Database): Promise<void> {
  await db.delete(oneTimeLinks);
}

/** Whether the token is of a link that still works. It no longer does after this. */
export async function redeemLink(db: Database, text: string): Promise<boolean> {
  const token = parseToken(text);
  if (!token) {
    return false;
  }

  const isUsable = and(eq(oneTimeLinks.id, token.id), gt(oneTimeLinks.expiresAt, new Date()));
  const link = (await db.select().from(oneTimeLinks).where(isUsable)).at(0);
  if (!link || !matchesHash(token.secret, link.secretHash)) {
    return false;
  }
  // Of several simultaneous attempts, only one deletes the row.
  const used = await db.delete(oneTimeLinks).where(isUsable).returning({ id: oneTimeLinks.id });
  return used.length === 1;
}
