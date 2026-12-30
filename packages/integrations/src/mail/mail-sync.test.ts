import { createServer } from "node:net";
import { once } from "node:events";
import { setImmediate } from "node:timers/promises";
import { inspect } from "node:util";

import { expect, it } from "@effect/vitest";
import { sql } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { parseJsonRecord } from "@clanki/contracts/parse";
import { topics } from "@clanki/contracts/topics";
import { type Database, Db, dbLayer } from "@clanki/db/service";
import { announce } from "@clanki/db/changes";
import { createCredentialStore } from "@clanki/db/credentials";
import { integrations, integrationSyncRuns, jobs, storedCredentials } from "@clanki/db/schema";
import { entityQueriesLayer } from "@clanki/db/entity-queries";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { createLink } from "@clanki/ontology/links";
import { deleteRow, insertRows, listRows } from "@clanki/ontology/rows";

import { requireIntegration } from "../integrations.ts";
import { IntegrationSettings } from "../settings.ts";
import { connectMail, MailServer, mailServerLayer, type ConnectMailOptions } from "./connection.ts";
import { createMailError, type MailError } from "./errors.ts";
import { LoginLimit, loginLimitLayer } from "./login-limit.ts";
import {
  connectMailbox,
  disconnectMailbox,
  mailSyncLayer,
  runMailSyncJob,
  stopMailboxes,
  syncMailboxNow,
} from "./mail-sync.ts";

vi.mock(import("@clanki/db/changes"), { spy: true });

const KEY = "abcdefghijklmnop";
const INPUT = { type: "gmail", address: "ada@gmail.com", key: KEY } as const;
const unreachable = createMailError({ code: "mail_unreachable", message: "Unreachable" });
const refused = createMailError({ code: "mail_key_refused", message: "Refused" });
const unreadable = createMailError({ code: "mail_message_unreadable", message: "Unreadable" });
const MANY_PARTS = `Content-Type: multipart/mixed; boundary=b\r\n\r\n${"--b\r\n\r\n".repeat(1001)}`;
const onError = vi.fn<ReportError>();

const database = setUpTestDatabase();
let db: Database;
let mail: ReturnType<typeof createMail>;
let afterQuery: Effect.Effect<void>;

beforeEach(async () => {
  afterQuery = Effect.void;
  onError.mockClear();
  db = database.db;
  await createTestUser(db);
  mail = createMail();
});

const toRef = (uid: number) => ({ uid, id: `a${uid}`, receivedAt: new Date(uid) });

function createMail() {
  const state = {
    messages: ["first", "second", "third"],
    /** Those that the careful way refuses, because they have too many parts. */
    withManyParts: new Set<number>(),
    readCarefully: [] as number[],
    deleted: new Set<number>(),
    uidValidity: "1",
    logins: 0,
    open: 0,
    signIn: Effect.void as Effect.Effect<void, MailError>,
    onRead: (_uid: number, _drop: Effect.Effect<void>): Effect.Effect<void, MailError> =>
      Effect.void,
    drop: Effect.void,
    /** Ends the connection without an error. */
    hangUp: Effect.void,
    change: () => {},
  };
  const connect = Effect.fnUntraced(function* ({ onChange }: ConnectMailOptions) {
    state.logins += 1;
    state.change = () => onChange?.();
    const ended = yield* Deferred.make<MailError | null>();
    const drop = Effect.asVoid(Deferred.succeed(ended, unreachable));
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        state.open += 1;
      }),
      () =>
        Effect.sync(() => {
          state.open -= 1;
        }),
    );
    yield* state.signIn;
    state.drop = drop;
    state.hangUp = Effect.asVoid(Deferred.succeed(ended, null));
    const uids = () =>
      state.messages.map((_, index) => index + 1).filter((uid) => !state.deleted.has(uid));
    const step = <T>(answer: () => T) =>
      Effect.suspend(() =>
        Deferred.isDoneUnsafe(ended) ? Effect.fail(unreachable) : Effect.sync(answer),
      );
    return {
      ended: Deferred.await(ended),
      takeReceivedBytes: () => 1,
      close: Effect.asVoid(Deferred.succeed(ended, null)),
      openAllMail: step(() => ({
        uidValidity: state.uidValidity,
        uidNext: state.messages.length + 1,
        messageCount: uids().length,
      })),
      listUidsFrom: (from: number) => step(() => uids().filter((uid) => uid >= from)),
      findOldestUid: step(() => uids().at(0) ?? null),
      findUid: () => step(() => null),
      listNewestUids: (limit: number) => step(() => uids().slice(-limit).toReversed()),
      visitAllMessages: (visit: (message: ReturnType<typeof toRef>) => void) =>
        step(() => {
          for (const uid of uids()) {
            visit(toRef(uid));
          }
        }),
      listDiscardedIds: step(() => new Set<string>()),
      findMessage: (uid: number) => step(() => toRef(uid)),
      readPart: () => step(() => null),
      readMessage: (uid: number) =>
        Effect.andThen(
          Effect.raceFirst(
            state.onRead(uid, drop),
            Effect.andThen(Deferred.await(ended), Effect.fail(unreachable)),
          ),
          step(() => ({
            ...toRef(uid),
            header: Buffer.from(`Subject: ${state.messages[uid - 1]}`),
            structure: { type: "text/plain" },
          })),
        ),
      readSource: (uid: number) =>
        step(() => {
          state.readCarefully.push(uid);
          return {
            ...toRef(uid),
            source: Buffer.from(
              `Subject: ${state.messages[uid - 1]}\r\n${state.withManyParts.has(uid) ? MANY_PARTS : "\r\n"}`,
            ),
          };
        }),
    };
  });
  return Object.assign(state, { connect });
}

const settings = Layer.succeed(IntegrationSettings, {
  provider: gmail,
  credentials: createCredentialStore({ find: () => "secret", findOrCreate: () => "secret" }),
  onError,
});
const services = Layer.mergeAll(
  entityQueriesLayer,
  loginLimitLayer,
  mailSyncLayer,
  settings,
  Layer.succeed(MailServer, { connect: (options) => mail.connect(options) }),
).pipe(
  Layer.provideMerge(
    Layer.effect(
      Db,
      Effect.map(Db, ({ query }) => ({
        query: (run) => Effect.tap(query(run), () => afterQuery),
      })),
    ).pipe(Layer.provide(dbLayer)),
  ),
);

/** The database answers in real time, so this lets the test clock run for as long as that takes. */
const settle = Effect.fnUntraced(function* <A, E, R>(work: Effect.Effect<A, E, R>) {
  const fiber = yield* Effect.forkChild(work);
  while (!fiber.pollUnsafe()) {
    yield* TestClock.adjust("20 millis");
    yield* Effect.promise(() => setImmediate());
  }
  return yield* Fiber.join(fiber);
});
const waitFor = (check: () => void | Promise<void>) => Effect.promise(() => vi.waitFor(check));
const waitForLogins = (count: number) => waitFor(() => expect(mail.logins).toBe(count));

const dropConnection = Effect.gen(function* () {
  yield* mail.drop;
  yield* Effect.promise(() => vi.waitUntil(() => mail.open === 0));
});

/** A query in every minute lets the queries before a login keep up with the test clock. */
const countMinutesUntilLogin = Effect.fnUntraced(function* (count: number) {
  let minutes = 0;
  while (mail.logins < count) {
    yield* TestClock.adjust("1 minute");
    yield* Effect.promise(listIntegrations);
    minutes += 1;
  }
  return minutes;
});

const listSubjects = () =>
  Effect.promise(async () => {
    const rows = await db.all(
      sql`SELECT group_concat(subject, ' ' ORDER BY subject) AS subjects FROM entity_email`,
    );
    return rows.at(0);
  });
const listJobs = () => db.select().from(jobs);
const listIntegrations = () => db.select().from(integrations);
const listRunStatuses = () =>
  Effect.promise(async () =>
    (await db.select().from(integrationSyncRuns)).map(({ status }) => status),
  );

const connect = Effect.gen(function* () {
  const integrationId = yield* settle(connectMailbox("user-1", INPUT));
  yield* Effect.promise(() => vi.waitUntil(async () => (await listJobs()).length === 1));
  return integrationId;
});

it.effect("gives up on a server that does not answer, and saves nothing", () =>
  Effect.gen(function* () {
    mail.signIn = Effect.never;
    const connecting = yield* Effect.forkChild(Effect.flip(connectMailbox("user-1", INPUT)));
    yield* waitForLogins(1);
    yield* TestClock.adjust("30 seconds");

    expect(yield* Fiber.join(connecting)).toMatchObject({ code: "mail_unreachable", status: 502 });
    expect(mail.open).toBe(0);
    expect(yield* Effect.promise(listIntegrations)).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("cancels what is being connected, also what waits for its turn, when mail stops", () =>
  Effect.gen(function* () {
    mail.signIn = Effect.never;
    const first = yield* Effect.forkChild(Effect.flip(connectMailbox("user-1", INPUT)));
    const second = yield* Effect.forkChild(Effect.flip(connectMailbox("user-1", INPUT)));
    yield* waitForLogins(1);
    yield* stopMailboxes;

    expect(yield* Fiber.join(first)).toMatchObject({ code: "mail_connect_cancelled" });
    expect(yield* Fiber.join(second)).toMatchObject({ code: "mail_connect_cancelled" });
    expect(mail).toMatchObject({ logins: 1, open: 0 });
  }).pipe(Effect.provide(services)),
);

it.effect("explains a refused connection without the password", () =>
  Effect.gen(function* () {
    const server = createServer().listen(0, "127.0.0.1");
    yield* Effect.promise(() => once(server, "listening"));
    const address = server.address();
    yield* Effect.promise(() => once(server.close(), "close"));
    const port = typeof address === "object" ? (address?.port ?? 0) : 0;
    const provider = { ...gmail, host: "127.0.0.1", port };

    const error = yield* connectMail({ provider, address: INPUT.address, key: KEY, onError }).pipe(
      Effect.scoped,
      Effect.flip,
    );
    expect(error).toMatchObject({ code: "mail_unreachable" });
    expect(inspect(error, { depth: 10, showHidden: true })).not.toContain(KEY);
  }).pipe(Effect.provide(mailServerLayer)),
);

it.effect("connects again after a drop, and waits longer each time that fails", () =>
  Effect.gen(function* () {
    yield* connect;
    mail.signIn = Effect.fail(unreachable);
    yield* mail.drop;
    // The first two logins tested the password and started the connection.
    yield* waitFor(() => expect(mail.open).toBe(0));
    yield* TestClock.adjust("1 second");
    yield* waitForLogins(3);
    expect(yield* Effect.promise(listIntegrations)).toMatchObject([{ lastSyncError: null }]);

    yield* TestClock.adjust("3 seconds");
    expect(mail.logins).toBe(3);
    yield* TestClock.adjust("1 second");
    yield* waitForLogins(4);
    yield* waitFor(async () =>
      expect(await listIntegrations()).toMatchObject([{ lastSyncError: "Unreachable" }]),
    );
  }).pipe(Effect.provide(services)),
);

/** The oldest of these logins stops counting a minute later. */
const useAutomaticLogins = Effect.fnUntraced(function* (count: number) {
  const logins = yield* LoginLimit;
  yield* Effect.forEach(Array.from({ length: count }), () => logins.take("automatic"));
  yield* TestClock.adjust("59 minutes");
});

it.effect("waits an hour after a refusal, also when a login is allowed sooner", () =>
  Effect.gen(function* () {
    yield* useAutomaticLogins(39);
    yield* connect;
    mail.signIn = Effect.fail(refused);
    yield* dropConnection;
    yield* TestClock.adjust("1 second");
    yield* waitForLogins(3);

    expect(yield* countMinutesUntilLogin(4)).toBeGreaterThanOrEqual(60);
  }).pipe(Effect.provide(services)),
);

it.effect("connects as soon as a login is allowed when it only ran out of logins", () =>
  Effect.gen(function* () {
    yield* useAutomaticLogins(40);
    yield* connect;
    yield* mail.drop;
    yield* waitFor(async () =>
      expect((await listIntegrations()).at(0)?.lastSyncError).toContain("very often"),
    );

    expect(yield* countMinutesUntilLogin(3)).toBeLessThan(30);
  }).pipe(Effect.provide(services)),
);

it.effect("forgets a refusal once it could sign in again, also when no sync followed", () =>
  Effect.gen(function* () {
    yield* connect;
    mail.signIn = Effect.fail(refused);
    yield* dropConnection;
    yield* TestClock.adjust("1 second");
    yield* waitForLogins(3);
    mail.signIn = Effect.void;
    yield* countMinutesUntilLogin(4);
    yield* mail.hangUp;

    expect(yield* countMinutesUntilLogin(5)).toBeLessThan(30);
  }).pipe(Effect.provide(services)),
);

/** Asks for a sync while Clanki signs in by itself, which goes on once `answer` is done. */
const askWhileConnecting = Effect.fnUntraced(function* () {
  const integrationId = yield* connect;
  const answer = yield* Deferred.make<true>();
  mail.signIn = Effect.asVoid(Deferred.await(answer));
  yield* dropConnection;
  yield* TestClock.adjust("1 second");
  yield* waitForLogins(3);
  const ask = Effect.forkChild(syncMailboxNow(integrationId), { startImmediately: true });
  return { integrationId, answer, ask };
});

it.effect("does not use a login of the user later when they asked for a sync in time", () =>
  Effect.gen(function* () {
    const logins = yield* LoginLimit;
    const { answer, ask } = yield* askWhileConnecting();
    const asked = yield* ask;
    yield* Deferred.succeed(answer, true);
    yield* settle(Fiber.join(asked));
    yield* dropConnection;
    yield* TestClock.adjust("4 seconds");
    yield* waitForLogins(4);

    // Of the 20, connecting the mailbox used two.
    expect(logins.getWait("user", yield* Clock.currentTimeMillis, 18)).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect("syncs with the connection being made when the user has no logins left", () =>
  Effect.gen(function* () {
    const logins = yield* LoginLimit;
    const { answer, ask } = yield* askWhileConnecting();
    yield* Effect.forEach(Array.from({ length: 18 }), () => logins.take("user"));
    const asked = yield* ask;
    yield* Deferred.succeed(answer, true);
    yield* settle(Fiber.join(asked));

    expect(mail.logins).toBe(3);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
  }).pipe(Effect.provide(services)),
);

it.effect("answers who waits for a connection when the user disconnects", () =>
  Effect.gen(function* () {
    const { integrationId, ask } = yield* askWhileConnecting();
    const asked = yield* ask;
    yield* disconnectMailbox(integrationId);

    expect(yield* Effect.flip(Fiber.join(asked))).toMatchObject({ code: "mail_unreachable" });
  }).pipe(Effect.provide(services)),
);

it.effect("tells open apps how a sync ended once, and not for each message", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    vi.mocked(announce).mockClear();
    yield* settle(syncMailboxNow(integrationId));
    const told = vi.mocked(announce).mock.calls.flatMap(([changed]) => changed);
    expect(told).toStrictEqual([
      ...Array.from({ length: 3 }, () => topics.rows("email")),
      topics.integrations,
    ]);

    vi.mocked(announce).mockClear();
    yield* disconnectMailbox(integrationId);
    expect(announce).toHaveBeenCalledExactlyOnceWith([topics.integrations]);
  }).pipe(Effect.provide(services)),
);

it.effect("records a sync that lost its connection as failed, and goes on where it stopped", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    mail.onRead = (uid, drop) => (uid === 2 ? drop : Effect.void);
    yield* settle(runMailSyncJob({ integrationId }));
    expect(yield* listRunStatuses()).toStrictEqual(["failed"]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "third" });

    const read: number[] = [];
    mail.onRead = (uid) =>
      Effect.sync(() => {
        read.push(uid);
      });
    yield* settle(syncMailboxNow(integrationId));
    expect(read).toStrictEqual([2, 1]);
    expect(yield* listRunStatuses()).toStrictEqual(["failed", "success"]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
  }).pipe(Effect.provide(services)),
);

it.effect("records an interrupted sync as failed, and adds nothing twice when it runs again", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    const isReading = yield* Deferred.make<true>();
    mail.onRead = (uid) =>
      uid === 2 ? Effect.andThen(Deferred.succeed(isReading, true), Effect.never) : Effect.void;
    const job = yield* Effect.forkChild(runMailSyncJob({ integrationId }));
    yield* settle(Deferred.await(isReading));
    yield* Fiber.interrupt(job);
    expect(yield* listRunStatuses()).toStrictEqual(["failed"]);

    // As if the server had stopped after it wrote the row, but before it saved that.
    yield* Effect.promise(() => db.run(sql`DELETE FROM imap_messages`));
    mail.onRead = () => Effect.void;
    yield* settle(runMailSyncJob({ integrationId }));
    expect(yield* listRunStatuses()).toStrictEqual(["failed", "success"]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
  }).pipe(Effect.provide(services)),
);

it.effect("writes every row once and keeps a success, wherever a sync is interrupted", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    let isInterrupted = true;
    for (let stopAfter = 1; isInterrupted; stopAfter += 1) {
      const sync = yield* Effect.forkChild(syncMailboxNow(integrationId));
      let queries = 0;
      afterQuery = Effect.sync(() => {
        queries += 1;
        if (queries === stopAfter) {
          sync.interruptUnsafe();
        }
      });
      yield* settle(Fiber.await(sync));
      isInterrupted = queries >= stopAfter;
    }

    const runs = yield* Effect.promise(() => db.select().from(integrationSyncRuns));
    const stats = runs.map((run) => parseJsonRecord(run.stats));
    expect(stats.reduce((sum, { inserted }) => sum + Number(inserted), 0)).toBe(3);
    expect(stats.reduce((sum, { updated }) => sum + Number(updated), 0)).toBe(0);
    // Two queries save a success. The last sync was not interrupted.
    expect(runs.slice(-4)).toMatchObject([
      { status: "failed" },
      { status: "success" },
      { status: "success" },
      { status: "success" },
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect("does not leave a message out when something else than its content is wrong", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    mail.onRead = (uid) => (uid === 2 ? Effect.die(new TypeError("A mistake")) : Effect.void);
    yield* settle(Effect.exit(runMailSyncJob({ integrationId })));
    mail.onRead = () => Effect.void;
    yield* settle(runMailSyncJob({ integrationId }));

    expect(yield* listRunStatuses()).toStrictEqual(["failed", "success"]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
  }).pipe(Effect.provide(services)),
);

it.effect("keeps a deleted message for as long as another row links to it", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    yield* settle(syncMailboxNow(integrationId));
    yield* createEntity({ name: "parcel", columns: [] });
    yield* createLink({ source: "parcel", target: "email", linkName: "mail", required: false });
    // The newest message was imported first.
    yield* insertRows("parcel", [{ mail_id: 3 }]);

    mail.deleted = new Set([1, 2]);
    yield* settle(syncMailboxNow(integrationId));
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first third" });

    yield* deleteRow("parcel", 1);
    yield* settle(syncMailboxNow(integrationId));
    expect(yield* listSubjects()).toStrictEqual({ subjects: "third" });
  }).pipe(Effect.provide(services)),
);

it.effect("leaves a table of the user with the same name alone", () =>
  Effect.gen(function* () {
    yield* createEntity({ name: "email", columns: [] });
    yield* insertRows("email", [{}]);

    const integrationId = yield* connect;
    yield* settle(syncMailboxNow(integrationId));

    expect(yield* listRows("email")).toStrictEqual([{ id: 1 }]);
    expect(yield* listRows("email_2")).toHaveLength(3);
  }).pipe(Effect.provide(services)),
);

it.effect("still makes jobs of news after a job was interrupted while it waited", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    const isReading = yield* Deferred.make<true>();
    mail.onRead = () => Effect.andThen(Deferred.succeed(isReading, true), Effect.never);
    yield* Effect.forkChild(runMailSyncJob({ integrationId }));
    yield* Deferred.await(isReading);
    mail.change();
    yield* waitFor(async () => expect(await listJobs()).toHaveLength(2));
    const waiting = yield* Effect.forkChild(runMailSyncJob({ integrationId }), {
      startImmediately: true,
    });
    yield* Fiber.interrupt(waiting);

    mail.change();
    yield* waitFor(async () => expect(await listJobs()).toHaveLength(3));
  }).pipe(Effect.provide(services)),
);

it.effect(
  "goes on after a message that ends the connection each time, and reads it in another way",
  () =>
    Effect.gen(function* () {
      const integrationId = yield* connect;
      mail.onRead = (uid, drop) => (uid === 2 ? drop : Effect.void);
      for (let count = 1; count <= 3; count += 1) {
        yield* settle(Effect.flip(syncMailboxNow(integrationId)));
      }
      yield* settle(syncMailboxNow(integrationId));

      expect(yield* listRunStatuses()).toStrictEqual(["failed", "failed", "failed", "partial"]);
      expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
    }).pipe(Effect.provide(services)),
);

/** Leaves the last message to the careful way, which refuses it, and then to its one normal try. */
const readUntilLastTry = Effect.fnUntraced(function* (
  lastTry: (drop: Effect.Effect<void>) => Effect.Effect<void, MailError>,
) {
  yield* TestClock.adjust("1 day");
  const integrationId = yield* connect;
  mail.withManyParts = new Set([3]);
  mail.onRead = () => Effect.fail(unreadable);
  yield* settle(Effect.flip(syncMailboxNow(integrationId)));

  const read: number[] = [];
  mail.onRead = (uid, drop) =>
    Effect.suspend(() => {
      read.push(uid);
      return read.length === 1 ? lastTry(drop) : Effect.void;
    });
  yield* settle(Effect.exit(syncMailboxNow(integrationId)));
  const countFailed = Effect.map(
    requireIntegration(integrationId, "user-1"),
    ({ failedMessages }) => failedMessages,
  );
  return { integrationId, read, countFailed };
});

it.effect("reads a message in the normal way once the careful way has refused it", () =>
  Effect.gen(function* () {
    const { read, countFailed } = yield* readUntilLastTry(() => Effect.void);
    expect(read).toStrictEqual([3]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
    expect(yield* countFailed).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect("reads a message that both ways refused only again with a newer reader", () =>
  Effect.gen(function* () {
    const { integrationId, read, countFailed } = yield* readUntilLastTry(() =>
      Effect.fail(unreadable),
    );
    for (let count = 1; count <= 2; count += 1) {
      yield* settle(syncMailboxNow(integrationId));
    }
    expect(read).toStrictEqual([3]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second" });
    expect(yield* countFailed).toBe(1);

    mail.withManyParts.clear();
    yield* Effect.promise(() =>
      db.run(sql`UPDATE imap_messages SET refused_by = 0 WHERE refused_by IS NOT NULL`),
    );
    yield* settle(syncMailboxNow(integrationId));
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
    expect(yield* countFailed).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect("still knows which messages it refused after the server numbers all anew", () =>
  Effect.gen(function* () {
    const { integrationId, read, countFailed } = yield* readUntilLastTry(() =>
      Effect.fail(unreadable),
    );
    yield* settle(syncMailboxNow(integrationId));
    mail.uidValidity = "2";
    yield* settle(syncMailboxNow(integrationId));
    expect(read).toStrictEqual([3]);
    expect(yield* countFailed).toBe(1);
  }).pipe(Effect.provide(services)),
);

it.effect("tries what it could not read once more after the same address is connected again", () =>
  Effect.gen(function* () {
    // The first import takes the newest 50, so it leaves the oldest one out.
    mail.messages = Array.from({ length: 51 }, (_, index) => `m${index + 1}`);
    const failing = 49;
    yield* TestClock.adjust("1 day");
    const integrationId = yield* connect;
    mail.withManyParts = new Set([failing]);
    mail.onRead = (uid) => (uid === failing ? Effect.fail(unreadable) : Effect.void);
    // The normal way fails, then the careful way and the last try, and then there is nothing to do.
    yield* settle(Effect.flip(syncMailboxNow(integrationId)));
    yield* settle(Effect.flip(syncMailboxNow(integrationId)));
    yield* settle(syncMailboxNow(integrationId));

    const readNormally: number[] = [];
    mail.onRead = (uid) =>
      Effect.sync(() => {
        readNormally.push(uid);
      });
    const reconnectAndSync = Effect.gen(function* () {
      yield* disconnectMailbox(integrationId);
      yield* settle(connectMailbox("user-1", INPUT));
      yield* waitFor(() => expect(mail.open).toBe(1));
      mail.readCarefully = [];
      yield* settle(runMailSyncJob({ integrationId }));
      return (yield* requireIntegration(integrationId, "user-1")).failedMessages;
    });

    expect(yield* reconnectAndSync).toBe(1);
    expect(mail.readCarefully).toStrictEqual([failing]);
    expect(yield* listRows("email")).toHaveLength(49);

    mail.withManyParts.clear();
    expect(yield* reconnectAndSync).toBe(0);
    expect(mail.readCarefully).toStrictEqual([failing]);
    expect(readNormally).toStrictEqual([]);
    expect(yield* listRows("email")).toHaveLength(50);
  }).pipe(Effect.provide(services)),
);

it.effect("gives a message another normal try when the connection ended during it", () =>
  Effect.gen(function* () {
    const { integrationId, read, countFailed } = yield* readUntilLastTry((drop) => drop);
    expect(read).toStrictEqual([3]);
    expect(yield* countFailed).toBe(1);

    // The careful way comes first again.
    yield* settle(syncMailboxNow(integrationId));
    expect(read).toStrictEqual([3]);
    yield* settle(syncMailboxNow(integrationId));
    expect(read).toStrictEqual([3, 3]);
    expect(yield* listSubjects()).toStrictEqual({ subjects: "first second third" });
    expect(yield* countFailed).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect("ends a running sync and forgets the password when the user disconnects", () =>
  Effect.gen(function* () {
    const integrationId = yield* connect;
    const isReading = yield* Deferred.make<true>();
    mail.onRead = () => Effect.andThen(Deferred.succeed(isReading, true), Effect.never);
    const syncing = yield* Effect.forkChild(Effect.flip(syncMailboxNow(integrationId)));
    yield* Deferred.await(isReading);
    yield* disconnectMailbox(integrationId);

    expect(yield* Fiber.join(syncing)).toMatchObject({ code: "sync_interrupted", status: 503 });
    expect(yield* listRunStatuses()).toStrictEqual(["failed"]);
    expect(mail.open).toBe(0);
    expect(yield* Effect.promise(() => db.select().from(storedCredentials))).toStrictEqual([]);
    expect(yield* Effect.flip(syncMailboxNow(integrationId))).toMatchObject({
      code: "integration_not_connected",
    });
  }).pipe(Effect.provide(services)),
);

it.effect("closes its connections when the services stop", () =>
  Effect.gen(function* () {
    yield* Effect.provide(
      Effect.andThen(
        connect,
        Effect.sync(() => expect(mail.open).toBe(1)),
      ),
      services,
    );
    expect(mail.open).toBe(0);
  }),
);
