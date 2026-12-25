import { eq, lte } from "drizzle-orm";

import { oneTimeLinks, sessions, user } from "#/db/auth-schema.ts";
import type { Database } from "#/db/index.ts";

import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without use. */
const SESSION_LIFETIME_MS = 30 * DAY_MS;

export type Session = Omit<typeof sessions.$inferSelect, "secretHash">;

/** Opens a session for the owner of this server and returns its token, which is stored nowhere. */
export async function createSession(db: Database, kind: Session["kind"]): Promise<string> {
  const owner = (await db.select({ id: user.id }).from(user).limit(1)).at(0);
  if (!owner) {
    throw new Error("The database has no owner.");
  }

  const token = createToken();
  const createdAt = new Date();
  await db.batch([
    db.delete(sessions).where(lte(sessions.expiresAt, createdAt)),
    db.insert(sessions).values({
      id: token.id,
      secretHash: hashSecret(token.secret),
      userId: owner.id,
      kind,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + SESSION_LIFETIME_MS),
    }),
  ]);
  return formatToken(token);
}

/** Finds the session of a token and, at most once a day, moves its end forward. */
export async function findSession(db: Database, text: string): Promise<Session | null> {
  const token = parseToken(text);
  if (!token) {
    return null;
  }
  const row = (await db.select().from(sessions).where(eq(sessions.id, token.id))).at(0);
  const now = Date.now();
  if (!row || row.expiresAt.getTime() <= now || !matchesHash(token.secret, row.secretHash)) {
    return null;
  }

  const { secretHash: _secretHash, ...session } = row;
  const expiresAt = new Date(now + SESSION_LIFETIME_MS);
  if (expiresAt.getTime() - session.expiresAt.getTime() < DAY_MS) {
    return session;
  }
  await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id));
  return { ...session, expiresAt };
}

export async function deleteSession(db: Database, id: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, id));
}

/** Also makes links that were not used yet worthless. */
export async function deleteAllSessions(db: Database): Promise<void> {
  await db.batch([db.delete(oneTimeLinks), db.delete(sessions)]);
}
