import { and, desc, eq, gt, lte, ne } from "drizzle-orm";

import { oneTimeLinks, sessions, user } from "@clanki/db/auth-schema";
import type { Database } from "@clanki/db";

import { announceEnd } from "./session-end.ts";
import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without use. */
const SESSION_LIFETIME_MS = 30 * DAY_MS;

export type Session = Omit<typeof sessions.$inferSelect, "secretHash">;

/** Opens a session for the owner of this server and returns its token, which is stored nowhere. */
export async function createSession(
  db: Database,
  kind: Session["kind"],
  device: Session["device"] = null,
): Promise<string> {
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
      device,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + SESSION_LIFETIME_MS),
    }),
  ]);
  return formatToken(token);
}

/**
 * Finds the session of a token and, at most once a day, moves its end forward. The phone app sends
 * its token as a bearer token and everything else as a cookie. Sent in the other way, it is worthless.
 */
export async function findSession(
  db: Database,
  text: string,
  sentAs: "bearer" | "cookie",
): Promise<Session | null> {
  const token = parseToken(text);
  if (!token) {
    return null;
  }
  const row = (await db.select().from(sessions).where(eq(sessions.id, token.id))).at(0);
  const now = Date.now();
  if (!row || row.expiresAt.getTime() <= now || !matchesHash(token.secret, row.secretHash)) {
    return null;
  }
  if ((row.kind === "app") !== (sentAs === "bearer")) {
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

/** Who has access, with the newest first. `lastUsedAt` can be a day too early. */
export async function listSessions(db: Database): Promise<Array<Session & { lastUsedAt: Date }>> {
  const rows = await db
    .select()
    .from(sessions)
    .where(gt(sessions.expiresAt, new Date()))
    .orderBy(desc(sessions.createdAt));
  return rows.map(({ secretHash: _secretHash, ...session }) => ({
    ...session,
    lastUsedAt: new Date(session.expiresAt.getTime() - SESSION_LIFETIME_MS),
  }));
}

/** Ends a session and what it still has open. */
export async function deleteSession(db: Database, id: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, id));
  announceEnd(id);
}

/** The same for all but the desktop app, which would come back. False when there is none with this id. */
export async function deleteDeviceSession(db: Database, id: string): Promise<boolean> {
  const isDevice = and(eq(sessions.id, id), ne(sessions.kind, "desktop"));
  const deleted = await db.delete(sessions).where(isDevice).returning({ id: sessions.id });
  if (deleted.length > 0) {
    announceEnd(id);
  }
  return deleted.length > 0;
}

export async function hasSession(db: Database, id: string): Promise<boolean> {
  return (await db.$count(sessions, eq(sessions.id, id))) > 0;
}

/** Also makes links that were not used yet worthless. */
export async function deleteAllSessions(db: Database): Promise<void> {
  await db.batch([db.delete(oneTimeLinks), db.delete(sessions)]);
  announceEnd("all");
}
