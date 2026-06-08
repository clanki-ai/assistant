import { and, eq, gt } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { sessions } from "#/db/schema.ts";

import { sha256Base64url, randomBase64url } from "#/lib/auth/crypto.ts";
import { findUserById } from "#/lib/auth/users.ts";

import type { AuthSession } from "#/lib/auth/types.ts";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24;

export async function createSession(userId: number) {
  const db = getDb();
  const token = randomBase64url(32);
  const tokenHash = await sha256Base64url(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return token;
}

export async function revokeSessionByToken(token: string) {
  const db = getDb();
  const tokenHash = await sha256Base64url(token);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function revokeAllSessionsForUser(userId: number) {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function getSessionByToken(token: string): Promise<AuthSession | null> {
  const db = getDb();
  const tokenHash = await sha256Base64url(token);
  const now = new Date();

  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!row) return null;

  const user = await findUserById(row.userId);
  if (!user) return null;

  return {
    sessionId: row.id,
    user,
  };
}
