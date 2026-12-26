import { and, desc, eq, gt, lte, ne } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks, sessions, user } from "@clanki/db/auth-schema";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";

import { announceEnd, waitForEnd } from "./session-end.ts";
import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without use. */
const SESSION_LIFETIME_MS = 30 * DAY_MS;

export type Session = Omit<typeof sessions.$inferSelect, "secretHash">;

/** Opens a session for the owner of this server and returns its token, which is stored nowhere. */
export const createSession = Effect.fnUntraced(function* (
  kind: Session["kind"],
  device: Session["device"] = null,
) {
  const owner = (yield* query((db) => db.select({ id: user.id }).from(user).limit(1))).at(0);
  if (!owner) {
    return yield* Effect.die(new Error("The database has no owner."));
  }

  const token = createToken();
  const now = yield* Clock.currentTimeMillis;
  const createdAt = new Date(now);
  yield* query((db) =>
    db.batch([
      db.delete(sessions).where(lte(sessions.expiresAt, createdAt)),
      db.insert(sessions).values({
        id: token.id,
        secretHash: hashSecret(token.secret),
        userId: owner.id,
        kind,
        device,
        createdAt,
        expiresAt: new Date(now + SESSION_LIFETIME_MS),
      }),
    ]),
  );
  return formatToken(token);
});

/**
 * Finds the session of a token and, at most once a day, moves its end forward. The phone app sends
 * its token as a bearer token and everything else as a cookie. Sent in the other way, it is worthless.
 */
export const findSession = Effect.fnUntraced(function* (text: string, sentAs: "bearer" | "cookie") {
  const token = parseToken(text);
  if (!token) {
    return null;
  }
  const row = (yield* query((db) =>
    db.select().from(sessions).where(eq(sessions.id, token.id)),
  )).at(0);
  const now = yield* Clock.currentTimeMillis;
  if (!row || row.expiresAt.getTime() <= now || !matchesHash(token.secret, row.secretHash)) {
    return null;
  }
  if ((row.kind === "app") !== (sentAs === "bearer")) {
    return null;
  }

  const { secretHash: _secretHash, ...rest } = row;
  const session: Session = rest;
  const expiresAt = new Date(now + SESSION_LIFETIME_MS);
  if (expiresAt.getTime() - session.expiresAt.getTime() < DAY_MS) {
    return session;
  }
  yield* query((db) => db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id)));
  return { ...session, expiresAt };
});

/** Who has access, with the newest first. `lastUsedAt` can be a day too early. */
export const listSessions = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const rows = yield* query((db) =>
    db.select().from(sessions).where(gt(sessions.expiresAt, now)).orderBy(desc(sessions.createdAt)),
  );
  return rows.map(({ secretHash: _secretHash, ...session }) => ({
    ...session,
    lastUsedAt: new Date(session.expiresAt.getTime() - SESSION_LIFETIME_MS),
  }));
});

/** Ends a session and what it still has open. */
export const deleteSession = Effect.fnUntraced(function* (id: string) {
  yield* query((db) => db.delete(sessions).where(eq(sessions.id, id)));
  yield* announceEnd(id);
});

class DeviceNotFound extends AppError {
  readonly _tag = "DeviceNotFound";

  constructor() {
    super("This device has no access any more", "not_found", 404);
  }
}

/** The same for all but the desktop app, which would come back. */
export const deleteDeviceSession = Effect.fnUntraced(function* (id: string) {
  const isDevice = and(eq(sessions.id, id), ne(sessions.kind, "desktop"));
  const deleted = yield* query((db) =>
    db.delete(sessions).where(isDevice).returning({ id: sessions.id }),
  );
  if (deleted.length === 0) {
    return yield* Effect.fail(new DeviceNotFound());
  }
  yield* announceEnd(id);
});

/** Also makes links that were not used yet worthless. */
export const deleteAllSessions = Effect.gen(function* () {
  yield* query((db) => db.batch([db.delete(oneTimeLinks), db.delete(sessions)]));
  yield* announceEnd("all");
});

/**
 * Does `work`, which takes longer than the check at the start of its request, for as long as the
 * session is there. Nothing at all when it has ended already.
 */
export const whileSessionLasts = Effect.fnUntraced(function* <E, R>(
  id: string,
  work: Effect.Effect<void, E, R>,
) {
  const checked = Effect.gen(function* () {
    // After the wait has begun, so that an end in between is not missed.
    const count = yield* query((db) => db.$count(sessions, eq(sessions.id, id)));
    if (count > 0) {
      yield* work;
    }
  });
  yield* waitForEnd(id, (hasEnded) => Effect.raceFirst(checked, hasEnded));
});
