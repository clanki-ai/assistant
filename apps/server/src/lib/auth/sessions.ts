import { and, desc, eq, gt, lte, ne } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { oneTimeLinks, sessions, user } from "@clanki/db/schema";
import { announce } from "@clanki/db/changes";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";

import { announceEnd, waitForEnd } from "./session-end.ts";
import { createToken, formatToken, hashSecret, matchesHash, parseToken } from "./tokens.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_LIFETIME_MS = 30 * DAY_MS;

export type Session = Omit<
  typeof sessions.$inferSelect,
  "secretHash" | "pushToken" | "relayDevice"
>;

function withoutPrivate({
  secretHash: _secretHash,
  pushToken: _pushToken,
  relayDevice: _relayDevice,
  ...session
}: typeof sessions.$inferSelect): Session {
  return session;
}

export const createSession = Effect.fnUntraced(function* (
  kind: Session["kind"],
  device: Session["device"] = null,
  relayDevice: string | null = null,
) {
  const owner = (yield* query((db) => db.select({ id: user.id }).from(user).limit(1))).at(0);
  if (!owner) {
    return yield* Effect.die(new Error("The database has no owner."));
  }

  const token = createToken();
  const now = yield* Clock.currentTimeMillis;
  const createdAt = new Date(now);
  yield* query(async (db) => {
    await db.batch([
      db.delete(sessions).where(lte(sessions.expiresAt, createdAt)),
      db.insert(sessions).values({
        id: token.id,
        secretHash: hashSecret(token.secret),
        userId: owner.id,
        kind,
        device,
        createdAt,
        relayDevice,
        expiresAt: new Date(now + SESSION_LIFETIME_MS),
      }),
    ]);
    announce([topics.devices]);
  });
  return formatToken(token);
});

/** A token of the phone app is worthless in a cookie, and any other one as a bearer token. */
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

  const session = withoutPrivate(row);
  const expiresAt = new Date(now + SESSION_LIFETIME_MS);
  if (expiresAt.getTime() - session.expiresAt.getTime() < DAY_MS) {
    return session;
  }
  yield* query(async (db) => {
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id));
    // When a device was used last, which this tells once a day.
    announce([topics.devices]);
  });
  return { ...session, expiresAt };
});

export const listSessions = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const rows = yield* query((db) =>
    db.select().from(sessions).where(gt(sessions.expiresAt, now)).orderBy(desc(sessions.createdAt)),
  );
  return rows.map((row) => ({
    ...withoutPrivate(row),
    lastUsedAt: new Date(row.expiresAt.getTime() - SESSION_LIFETIME_MS),
  }));
});

export const deleteSession = Effect.fnUntraced(function* (id: string) {
  yield* query(async (db) => {
    await db.delete(sessions).where(eq(sessions.id, id));
    announce([topics.devices]);
  });
  yield* announceEnd(id);
});

class DeviceNotFound extends AppError {
  readonly _tag = "DeviceNotFound";

  constructor() {
    super("This device has no access any more", "not_found", 404);
  }
}

export const deleteDeviceSession = Effect.fnUntraced(function* (id: string) {
  const isDevice = and(eq(sessions.id, id), ne(sessions.kind, "desktop"));
  const deleted = yield* query(async (db) => {
    const devices = await db.delete(sessions).where(isDevice).returning({ id: sessions.id });
    if (devices.length > 0) {
      announce([topics.devices]);
    }
    return devices;
  });
  if (deleted.length === 0) {
    return yield* Effect.fail(new DeviceNotFound());
  }
  yield* announceEnd(id);
});

export const deleteAllSessions = Effect.gen(function* () {
  yield* query((db) => db.batch([db.delete(oneTimeLinks), db.delete(sessions)]));
  yield* announceEnd("all");
});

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
