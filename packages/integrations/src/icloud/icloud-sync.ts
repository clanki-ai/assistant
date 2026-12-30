import { createHash } from "node:crypto";

import { and, asc, eq, notInArray } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";

import { getTimeZone } from "@clanki/contracts/dates";
import type {
  ChooseCalendarInput,
  ChooseIcloudPartInput,
  ConnectIcloudInput,
  IcloudParts,
} from "@clanki/contracts/integrations/icloud";
import type { OntologyEventSource } from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { icloudAccounts, icloudCalendars, icloudEvents, integrations } from "@clanki/db/schema";
import { query, type Db } from "@clanki/db/service";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";

import { icloudEventsContract } from "../contracts/icloud.ts";
import { createCredential, eraseRemoved } from "../credentials.ts";
import { createIntegration, findIntegration } from "../integrations.ts";
import { ensureIntegrationTable } from "../schema.ts";
import { IntegrationSettings } from "../settings.ts";
import { downloadEvents, listCalendars, type Calendar } from "./caldav.ts";
import { deleteContacts, downloadChanges, saveContacts } from "./contacts.ts";
import type { IcloudLogin } from "./dav.ts";
import {
  CalendarNotFound,
  IcloudExists,
  IcloudNotConnected,
  IcloudNotReached,
  IcloudRefused,
} from "./errors.ts";
import { getPeriod, readEvents, type CalendarContent, type EventRow } from "./read.ts";
import { writeAs } from "./write-rows.ts";

const SYNC_INTERVAL = "15 minutes";

type Events = Map<string, EventRow & { calendar: string }>;
type Download = {
  version: string | undefined;
  /** With the time zone, on which the moments of whole days depend. */
  day: string;
  /** By the address of the event, which is needed to change it. */
  content: Map<string, CalendarContent>;
};

/** At the start of the ID of an event that an automation added. */
export const AUTOMATION_UID = "clanki-automation-";

export class IcloudSync extends Context.Service<
  IcloudSync,
  {
    /** Only for writing, so that a slow answer of Apple does not hold up a disconnect. */
    readonly changes: Semaphore.Semaphore;
    /**
     * For a whole sync, and for a change of an event with what is saved of it. Otherwise a sync could
     * save what it read before the change, or see the change first and start automations for it.
     */
    readonly exchanges: Semaphore.Semaphore;
    /** By the ID of the integration, like `downloads`. */
    readonly polling: FiberMap.FiberMap<number>;
    /** By the address of the calendar, so that only calendars that changed are downloaded. */
    readonly downloads: Map<number, ReadonlyMap<string, Download>>;
    readonly eraser: FiberHandle.FiberHandle;
  }
>()("@clanki/integrations/icloud/IcloudSync") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      changes: Semaphore.make(1),
      exchanges: Semaphore.make(1),
      polling: FiberMap.make<number>(),
      downloads: Effect.sync(() => new Map<number, ReadonlyMap<string, Download>>()),
      eraser: FiberHandle.make(),
    }),
  );
}

export const findAccounts = query((db) =>
  db
    .select({
      integrationId: icloudAccounts.integrationId,
      address: icloudAccounts.address,
      credentialId: icloudAccounts.credentialId,
      userId: integrations.userId,
      status: integrations.status,
      syncsCalendars: icloudAccounts.syncsCalendars,
      syncsContacts: icloudAccounts.syncsContacts,
    })
    .from(icloudAccounts)
    .innerJoin(integrations, eq(integrations.id, icloudAccounts.integrationId)),
);

export type Account = Effect.Success<typeof findAccounts>[number];

const findAccount = Effect.fnUntraced(function* (integrationId: number) {
  return (yield* findAccounts).find((account) => account.integrationId === integrationId);
});

const readLogin = Effect.fnUntraced(function* ({ integrationId, address, credentialId }: Account) {
  const { credentials, onError } = yield* IntegrationSettings;
  const key = yield* credentials.read(credentialId).pipe(
    Effect.catchTag("UnreadableCredentialError", (error) => {
      onError(error, { source: "icloud_credentials", integrationId });
      return Effect.fail(new IcloudRefused());
    }),
  );
  return { address, key };
});

export const listIcloudCalendars = (integrationId: number) =>
  query((db) =>
    db
      .select({
        url: icloudCalendars.url,
        name: icloudCalendars.name,
        isSynced: icloudCalendars.isSynced,
      })
      .from(icloudCalendars)
      .where(eq(icloudCalendars.integrationId, integrationId))
      .orderBy(asc(icloudCalendars.name)),
  );

/** Those that the user wants, so none while all calendars are off. */
export const listSyncedCalendars = Effect.fnUntraced(function* (integrationId: number) {
  const account = yield* findAccount(integrationId);
  const calendars = account?.syncsCalendars ? yield* listIcloudCalendars(integrationId) : [];
  return calendars.filter(({ isSynced }) => isSynced);
});

/** Calendars that are new are synced, until the user turns them off. */
const saveCalendars = (integrationId: number, calendars: readonly Calendar[]) =>
  query(async (db) => {
    const urls = calendars.map(({ url }) => url);
    await db.batch([
      db
        .delete(icloudCalendars)
        .where(
          and(
            eq(icloudCalendars.integrationId, integrationId),
            notInArray(icloudCalendars.url, urls),
          ),
        ),
      ...calendars.map(({ url, name }) =>
        db
          .insert(icloudCalendars)
          .values({ integrationId, url, name })
          .onConflictDoUpdate({
            target: [icloudCalendars.integrationId, icloudCalendars.url],
            set: { name },
          }),
      ),
    ]);
  });

const download = Effect.fnUntraced(function* (integrationId: number, login: IcloudLogin) {
  const { downloads } = yield* IcloudSync;
  const now = yield* Clock.currentTimeMillis;
  // The period moves on, so what did not change is still downloaded once a day.
  const day = `${new Date(now).toDateString()} ${getTimeZone()}`;
  const calendars = yield* listCalendars(login);
  const stored = yield* listIcloudCalendars(integrationId);
  const ignored = new Set(stored.flatMap(({ url, isSynced }) => (isSynced ? [] : [url])));
  const previous = downloads.get(integrationId);
  const current = new Map<string, Download>();
  for (const { url, version } of calendars) {
    if (ignored.has(url)) {
      continue;
    }
    const known = previous?.get(url);
    const isCurrent = version !== undefined && known?.version === version && known.day === day;
    const content = isCurrent
      ? known.content
      : new Map(
          (yield* downloadEvents(login, url, getPeriod(now))).map((event) => [
            event.url,
            readEvents([event.text], now),
          ]),
        );
    current.set(url, { version, day, content });
  }
  return { calendars, downloads: current };
});

/** An invitation has the same ID in each calendar that it is in. */
export const getIdPrefix = (url: string) => `${url}#`;

/** Only of the calendars that the user wants now, which can have changed during the download. */
const collectEvents = Effect.fnUntraced(function* (
  integrationId: number,
  downloads: ReadonlyMap<string, Download>,
) {
  const events: Events = new Map();
  let unreadable = 0;
  for (const { url, name } of yield* listSyncedCalendars(integrationId)) {
    for (const content of downloads.get(url)?.content.values() ?? []) {
      unreadable += content.unreadable;
      for (const [id, event] of content.events) {
        events.set(`${getIdPrefix(url)}${id}`, { calendar: name, ...event });
      }
    }
  }
  return { events, unreadable };
});

const toKey = (integrationId: number, externalId: string) => ({
  integrationId,
  externalKind: "event",
  externalId,
});

const toSource = ({ userId, integrationId }: Account): OntologyEventSource => ({
  type: "integration",
  userId,
  integrationId,
});

const listSaved = (integrationId: number) =>
  query((db) =>
    db.select().from(icloudEvents).where(eq(icloudEvents.integrationId, integrationId)),
  );

const deleteEvent = (table: string, integrationId: number, externalId: string) =>
  Effect.andThen(
    deleteRowByExternalKey(table, toKey(integrationId, externalId)),
    query((db) =>
      db
        .delete(icloudEvents)
        .where(
          and(
            eq(icloudEvents.integrationId, integrationId),
            eq(icloudEvents.externalId, externalId),
          ),
        ),
    ),
  ).pipe(
    // It stays for as long as another row links to it.
    Effect.catchTag("RowReferenced", () => Effect.void),
  );

const saveEvents = Effect.fnUntraced(function* (
  integrationId: number,
  events: Events,
  source: OntologyEventSource,
  /** Without it, all that is saved and not in `events` is gone. */
  previous?: ReadonlySet<string>,
) {
  const table = yield* ensureIntegrationTable(icloudEventsContract);
  const saved = yield* listSaved(integrationId);
  const hashes = new Map(saved.map(({ externalId, hash }) => [externalId, hash]));
  const write = writeAs(source);
  // Such as one that comes into the period, or whose change was cut off before its row was saved.
  const writeSilently = writeAs({ type: "system" });

  for (const [externalId, row] of events) {
    const hash = createHash("sha256").update(JSON.stringify(row)).digest("base64");
    if (hashes.get(externalId) === hash) {
      continue;
    }
    const state = { hash, endsAt: new Date(row.ends_at) };
    const isOfAutomation = !hashes.has(externalId) && externalId.includes(`#${AUTOMATION_UID}`);
    const save = isOfAutomation && source.type === "integration" ? writeSilently : write;
    yield* save(
      Effect.andThen(
        upsertRow(table, row, toKey(integrationId, externalId)),
        query((db) =>
          db
            .insert(icloudEvents)
            .values({ integrationId, externalId, ...state })
            .onConflictDoUpdate({
              target: [icloudEvents.integrationId, icloudEvents.externalId],
              set: state,
            }),
        ),
      ),
    );
  }

  const { from } = getPeriod(yield* Clock.currentTimeMillis);
  for (const { externalId, endsAt } of saved) {
    // Older events were not asked for, so nothing is known about them.
    const canBeGone = previous?.has(externalId) ?? endsAt >= from;
    if (!events.has(externalId) && canBeGone) {
      yield* write(deleteEvent(table, integrationId, externalId));
    }
  }
});

const saveState = (integrationId: number, changes: Partial<typeof integrations.$inferInsert>) =>
  query(async (db) => {
    await db.update(integrations).set(changes).where(eq(integrations.id, integrationId));
    announce([topics.integrations]);
  });

const describeUnreadable = (count: number) =>
  count === 1 ? "1 event could not be read." : `${count} events could not be read.`;

const withPermit = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  IcloudSync.use(({ changes }) => Semaphore.withPermit(changes, work));

const withExchange = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  IcloudSync.use(({ exchanges }) => Semaphore.withPermit(exchanges, work));

/** For what was read from Apple, during which the user can have made another choice. */
const saveIfWanted = Effect.fnUntraced(function* <A, E, R>(
  { integrationId, credentialId }: Account,
  isWanted: (current: Account) => boolean,
  save: Effect.Effect<A, E, R>,
) {
  const saveNow = Effect.gen(function* () {
    const current = yield* findAccount(integrationId);
    // It was disconnected or got another password in the meantime.
    if (current?.credentialId === credentialId && isWanted(current)) {
      yield* save;
    }
  });
  yield* withPermit(saveNow);
});

const syncCalendars = Effect.fnUntraced(function* (account: Account, login: IcloudLogin) {
  const { integrationId } = account;
  const { calendars, downloads: downloaded } = yield* download(integrationId, login);
  const { downloads } = yield* IcloudSync;
  const save = Effect.gen(function* () {
    yield* saveCalendars(integrationId, calendars);
    const { events } = yield* collectEvents(integrationId, downloaded);
    yield* saveEvents(integrationId, events, toSource(account));
    downloads.set(integrationId, downloaded);
  });
  yield* saveIfWanted(account, ({ syncsCalendars }) => syncsCalendars, save);
});

const syncContacts = Effect.fnUntraced(function* (account: Account, login: IcloudLogin) {
  const { integrationId } = account;
  const changes = yield* downloadChanges(integrationId, login);
  const save = saveContacts(integrationId, changes, toSource(account));
  yield* saveIfWanted(account, ({ syncsContacts }) => syncsContacts, save);
});

const countUnreadable = Effect.fnUntraced(function* (integrationId: number) {
  const { downloads } = yield* IcloudSync;
  return (yield* collectEvents(integrationId, downloads.get(integrationId) ?? new Map()))
    .unreadable;
});

const sync = Effect.fn("syncIcloud")(function* (integrationId: number) {
  const account =
    (yield* findAccount(integrationId)) ?? (yield* Effect.fail(new IcloudNotConnected()));
  const work = Effect.gen(function* () {
    const login = yield* readLogin(account);
    const calendars = yield* Effect.result(
      account.syncsCalendars ? syncCalendars(account, login) : Effect.void,
    );
    // Trouble with the one leaves the other alone, but a refused password is not sent again.
    const isRefused = Result.isFailure(calendars) && calendars.failure instanceof IcloudRefused;
    if (account.syncsContacts && !isRefused) {
      yield* syncContacts(account, login);
    }
    yield* Effect.fromResult(calendars);
  });

  const saveOutcome = (outcome: Effect.Effect<void, never, Db | IcloudSync>) =>
    saveIfWanted(account, () => true, outcome);
  yield* work.pipe(
    Effect.tapError((failure) =>
      saveOutcome(
        saveState(integrationId, {
          lastSyncError: failure.message,
          // The user has to enter another password. The other error passes by itself.
          ...(failure instanceof IcloudRefused ? { status: "error" } : {}),
        }),
      ),
    ),
    Effect.tapDefect(() =>
      saveState(integrationId, {
        lastSyncError: "Clanki could not save your iCloud data. It tries again by itself.",
      }),
    ),
  );
  const saveSuccess = Effect.gen(function* () {
    const unreadable = yield* countUnreadable(integrationId);
    yield* saveState(integrationId, {
      status: "connected",
      lastSyncAt: new Date(yield* Clock.currentTimeMillis),
      lastSyncError: unreadable > 0 ? describeUnreadable(unreadable) : null,
    });
  });
  yield* saveOutcome(saveSuccess);
});

export const syncIcloud = (integrationId: number) => withExchange(sync(integrationId));

const rejectLogin = Effect.fnUntraced(function* (
  { integrationId, credentialId }: Account,
  { message }: IcloudRefused,
) {
  // The user can have entered another password in the meantime.
  if ((yield* findAccount(integrationId))?.credentialId === credentialId) {
    yield* saveState(integrationId, { status: "error", lastSyncError: message });
  }
});

/**
 * For work on the events in iCloud, while no sync runs. Its `find` gives the address of an event from
 * the ID that its rows have.
 */
export const withIcloud = Effect.fnUntraced(function* <A, E, R>(
  userId: string,
  work: (icloud: {
    account: Account;
    login: IcloudLogin;
    find: (externalId: string) => string | undefined;
  }) => Effect.Effect<A, E, R>,
) {
  const account =
    (yield* findAccounts).find((candidate) => candidate.userId === userId) ??
    (yield* Effect.fail(new IcloudNotConnected()));
  const { integrationId, status } = account;
  // Apple can lock an account that keeps sending a password that it refused.
  if (status === "error") {
    return yield* Effect.fail(new IcloudRefused());
  }
  const { downloads } = yield* IcloudSync;
  const login = yield* readLogin(account);
  return yield* withExchange(
    Effect.gen(function* () {
      if (!downloads.has(integrationId)) {
        yield* syncCalendars(account, login).pipe(
          Effect.catchTag("IcloudUnreachable", () => Effect.fail(new IcloudNotReached())),
        );
      }
      const find = (externalId: string) => {
        const [calendar = "", ...id] = externalId.split("#");
        const content = downloads.get(integrationId)?.get(calendar)?.content ?? [];
        return [...content].find(([, { events }]) => events.has(id.join("#")))?.[0];
      };
      return yield* work({ account, login, find });
    }),
  ).pipe(
    Effect.tapError((error) =>
      error instanceof IcloudRefused ? rejectLogin(account, error) : Effect.void,
    ),
  );
});

/** Saves the rows of one event after a change of Clanki, or deletes them when `text` is null. */
export const saveEvent = Effect.fnUntraced(function* (
  account: Account,
  { calendar, url, text }: { calendar: string; url: string; text: string | null },
  source: OntologyEventSource,
) {
  const { downloads } = yield* IcloudSync;
  const { integrationId, credentialId } = account;
  const save = Effect.gen(function* () {
    const content = downloads.get(integrationId)?.get(calendar)?.content;
    const current = yield* findAccount(integrationId);
    const stored = (yield* listSyncedCalendars(integrationId)).find((one) => one.url === calendar);
    // The user can have disconnected it or turned the calendar off in the meantime.
    if (!content || current?.credentialId !== credentialId || !stored) {
      return;
    }
    const toId = (id: string) => `${getIdPrefix(calendar)}${id}`;
    const previous = new Set(Array.from(content.get(url)?.events.keys() ?? [], toId));
    const events: Events = new Map();
    if (text === null) {
      content.delete(url);
    } else {
      const read = readEvents([text], yield* Clock.currentTimeMillis);
      content.set(url, read);
      for (const [id, event] of read.events) {
        events.set(toId(id), { calendar: stored.name, ...event });
      }
    }
    yield* saveEvents(integrationId, events, source, previous);
  });
  yield* withPermit(Effect.uninterruptible(save));
});

const startPolling = Effect.fnUntraced(function* (integrationId: number) {
  const { onError } = yield* IntegrationSettings;
  const { polling } = yield* IcloudSync;
  const report = (error: unknown) =>
    Effect.sync(() => onError(error, { source: "icloud_sync", integrationId }));
  const poll = findAccount(integrationId).pipe(
    // Apple can lock an account that keeps sending a password that it refused.
    Effect.flatMap((account) =>
      account?.status === "error" ? Effect.void : syncIcloud(integrationId),
    ),
    // The sync has told the user already.
    Effect.catchTag(
      ["IcloudNotConnected", "IcloudRefused", "IcloudUnreachable"],
      () => Effect.void,
    ),
    Effect.catch(report),
    Effect.catchDefect(report),
    Effect.andThen(Effect.sleep(SYNC_INTERVAL)),
    Effect.forever,
  );
  yield* FiberMap.run(polling, integrationId, poll);
});

/** Not part of the layer, because it is for after the cleanup at startup. */
export const startIcloud = Effect.gen(function* () {
  for (const { integrationId } of yield* findAccounts) {
    yield* startPolling(integrationId);
  }
});

export const stopIcloud = IcloudSync.use(({ polling, eraser }) =>
  Effect.andThen(FiberHandle.clear(eraser), FiberMap.clear(polling)),
);

export const connectIcloud = Effect.fn("connectIcloud")(function* (
  userId: string,
  { address, key: text }: ConnectIcloudInput,
) {
  const settings = yield* IntegrationSettings;
  const key = text
    .toLowerCase()
    .replaceAll(/[^a-z]/g, "")
    .replaceAll(/.{4}(?=.)/g, "$&-");

  const findPrevious = Effect.gen(function* () {
    const existing = yield* findIntegration(userId, "icloud");
    const previous = existing && (yield* findAccount(existing.id));
    if (previous && previous.address !== address) {
      return yield* Effect.fail(new IcloudExists(previous.address));
    }
    return { existing, previous };
  });
  // First, so that the password of another account is not sent for nothing.
  yield* findPrevious;
  const calendars = yield* listCalendars({ address, key });

  const save = Effect.gen(function* () {
    const { existing, previous } = yield* findPrevious;
    yield* ensureIntegrationTable(icloudEventsContract);
    const credential = yield* createCredential(settings, "icloud", key);
    const { id } = existing ?? (yield* createIntegration(userId, "icloud"));
    const account = { address, credentialId: credential.id };
    yield* query(async (db) => {
      await db.batch([
        credential.insert(db),
        db
          .insert(icloudAccounts)
          .values({ integrationId: id, ...account, syncsContacts: true })
          .onConflictDoUpdate({ target: icloudAccounts.integrationId, set: account }),
        ...(previous ? settings.credentials.remove(db, previous.credentialId) : []),
        db
          .update(integrations)
          .set({ status: "syncing", lastSyncAt: null, lastSyncError: null })
          .where(eq(integrations.id, id)),
      ]);
      announce([topics.integrations]);
    });
    yield* saveCalendars(id, calendars);
    yield* startPolling(id);
    if (previous) {
      yield* eraseRemoved(settings, "icloud", yield* IcloudSync);
    }
    return id;
  });
  return yield* withPermit(Effect.uninterruptible(save));
});

/** All, or only those whose ID starts with the prefix. */
const deleteEvents = Effect.fnUntraced(function* (account: Account, prefix: string) {
  const { integrationId } = account;
  const table = yield* ensureIntegrationTable(icloudEventsContract);
  const write = writeAs(toSource(account));
  for (const { externalId } of yield* listSaved(integrationId)) {
    if (externalId.startsWith(prefix)) {
      yield* write(deleteEvent(table, integrationId, externalId));
    }
  }
});

export const findIcloudParts = Effect.fnUntraced(function* (integrationId: number) {
  const { syncsCalendars, syncsContacts } =
    (yield* findAccount(integrationId)) ?? (yield* Effect.fail(new IcloudNotConnected()));
  return { calendars: syncsCalendars, contacts: syncsContacts } satisfies IcloudParts;
});

/** What is turned off is deleted from Clanki. What is turned on is read at once. */
export const chooseIcloudPart = Effect.fn("chooseIcloudPart")(function* (
  integrationId: number,
  { part, isSynced }: ChooseIcloudPartInput,
) {
  const save = Effect.gen(function* () {
    const account =
      (yield* findAccount(integrationId)) ?? (yield* Effect.fail(new IcloudNotConnected()));
    yield* query((db) =>
      db
        .update(icloudAccounts)
        .set(part === "calendars" ? { syncsCalendars: isSynced } : { syncsContacts: isSynced })
        .where(eq(icloudAccounts.integrationId, integrationId)),
    );
    if (isSynced) {
      yield* startPolling(integrationId);
    } else if (part === "calendars") {
      yield* deleteEvents(account, "");
    } else {
      yield* deleteContacts(integrationId, toSource(account));
    }
    announce([topics.integrations]);
  });
  yield* withPermit(Effect.uninterruptible(save));
});

/** Events of a calendar that is turned off are deleted. One that is turned on is read at once. */
export const chooseCalendar = Effect.fn("chooseCalendar")(function* (
  integrationId: number,
  { url, isSynced }: ChooseCalendarInput,
) {
  const save = Effect.gen(function* () {
    const account =
      (yield* findAccount(integrationId)) ?? (yield* Effect.fail(new IcloudNotConnected()));
    const changed = yield* query((db) =>
      db
        .update(icloudCalendars)
        .set({ isSynced })
        .where(and(eq(icloudCalendars.integrationId, integrationId), eq(icloudCalendars.url, url)))
        .returning({ url: icloudCalendars.url }),
    );
    if (changed.length === 0) {
      return yield* Effect.fail(new CalendarNotFound());
    }
    if (isSynced) {
      yield* startPolling(integrationId);
    } else {
      yield* deleteEvents(account, getIdPrefix(url));
    }
    announce([topics.integrations]);
  });
  yield* withPermit(Effect.uninterruptible(save));
});

/** Also deletes the events, which would otherwise look current. */
export const disconnectIcloud = Effect.fn("disconnectIcloud")(function* (integrationId: number) {
  const settings = yield* IntegrationSettings;
  const icloudSync = yield* IcloudSync;
  const disconnect = Effect.gen(function* () {
    const account = yield* findAccount(integrationId);
    if (!account) {
      return;
    }
    yield* deleteEvents(account, "");
    yield* deleteContacts(integrationId, toSource(account));
    yield* query(async (db) => {
      await db.batch([
        db
          .update(integrations)
          .set({ status: "disconnected", lastSyncError: null })
          .where(eq(integrations.id, integrationId)),
        db.delete(icloudAccounts).where(eq(icloudAccounts.integrationId, integrationId)),
        ...settings.credentials.remove(db, account.credentialId),
      ]);
      announce([topics.integrations]);
    });
    yield* FiberMap.remove(icloudSync.polling, integrationId);
    icloudSync.downloads.delete(integrationId);
    yield* eraseRemoved(settings, "icloud", icloudSync);
  });
  yield* withPermit(disconnect);
}, Effect.uninterruptible);
