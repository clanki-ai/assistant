import { eq, lt } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { authHandoffs } from "#/db/schema.ts";

import { randomBase64url, sha256Base64url } from "#/lib/auth/crypto.ts";

const HANDOFF_TTL_MS = 60 * 1000;

export async function createHandoff(userId: number) {
  const db = getDb();
  const token = randomBase64url(32);
  const tokenHash = await sha256Base64url(token);
  const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);

  await db.insert(authHandoffs).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return token;
}

export async function consumeHandoff(token: string) {
  const db = getDb();
  const tokenHash = await sha256Base64url(token);
  const now = new Date();

  const [row] = await db
    .select()
    .from(authHandoffs)
    .where(eq(authHandoffs.tokenHash, tokenHash))
    .limit(1);

  if (!row || row.expiresAt <= now) {
    if (row) {
      await db.delete(authHandoffs).where(eq(authHandoffs.id, row.id));
    }
    return null;
  }

  await db.delete(authHandoffs).where(eq(authHandoffs.id, row.id));
  return row.userId;
}

export async function purgeExpiredHandoffs() {
  const db = getDb();
  await db.delete(authHandoffs).where(lt(authHandoffs.expiresAt, new Date()));
}
