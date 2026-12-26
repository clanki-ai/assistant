import { and, eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";

import { AppError } from "@clanki/contracts/errors";
import type { ConnectMailboxInput } from "@clanki/contracts/integrations/mail/types";
import { imapMailboxes, integrations } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { gmailContract } from "../contracts/gmail.ts";
import { ensureIntegrationSchema } from "../schema.ts";
import { connectMail, SIGN_IN_TIMEOUT } from "./connection.ts";
import { isMailError, NotConnected, toMailError } from "./errors.ts";
import { createLiveMailbox, createLoginLimitError, type LiveMailbox } from "./live-mailbox.ts";
import { LoginLimit, type LoginKind } from "./login-limit.ts";
import { MailSettings } from "./settings.ts";
import { findMailbox, listMailboxIds } from "./store.ts";

/** Until the next try to erase what another program kept in use. */
const ERASE_RETRY = "30 seconds";

/**
 * The connected mailboxes. It has none until `startMailboxes()`, and when the services stop, they are
 * closed.
 */
export class MailSync extends Context.Service<
  MailSync,
  {
    readonly live: Map<number, LiveMailbox>;
    /** What keeps each connection. Interrupting it closes the mailbox. */
    readonly keepers: FiberMap.FiberMap<number>;
    /** Connecting and disconnecting take several steps, which must not mix. */
    readonly changes: Semaphore.Semaphore;
    /** `cancelled` ends the logins for all changes that were asked for until now. */
    readonly connecting: { cancelled: Deferred.Deferred<never, ConnectCancelled> };
    readonly eraser: FiberHandle.FiberHandle;
  }
>()("@clanki/integrations/mail/MailSync") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      live: Effect.sync(() => new Map<number, LiveMailbox>()),
      keepers: FiberMap.make<number>(),
      changes: Semaphore.make(1),
      connecting: Effect.sync(() => ({
        cancelled: Deferred.makeUnsafe<never, ConnectCancelled>(),
      })),
      eraser: FiberHandle.make(),
    }),
  );
}

class ConnectCancelled extends AppError {
  readonly _tag = "ConnectCancelled";

  constructor() {
    super("Connecting was cancelled.", "mail_connect_cancelled", 409);
  }
}

class MailKeyInvalid extends AppError {
  readonly _tag = "MailKeyInvalid";

  constructor() {
    super(
      "An app password has 16 letters, in four groups of four. Your normal password does not work here.",
      "mail_key_invalid",
      422,
    );
  }
}

class MailboxExists extends AppError {
  readonly _tag = "MailboxExists";

  constructor(address: string) {
    super(
      `${address} is connected already. Disconnect it before you connect another mailbox.`,
      "mailbox_exists",
      409,
    );
  }
}

class CredentialKeyUnusable extends AppError {
  readonly _tag = "CredentialKeyUnusable";

  constructor(cause: unknown) {
    // It says which file is the problem, and what to do about it.
    const reason = cause instanceof Error ? cause.message : "The password could not be stored.";
    super(reason, "credential_key_unusable", 500, { cause });
  }
}

const findIntegration = Effect.fnUntraced(function* (userId: string) {
  const rows = yield* query((db) =>
    db
      .select({ id: integrations.id, lastAddress: integrations.lastAddress })
      .from(integrations)
      .where(and(eq(integrations.userId, userId), eq(integrations.type, gmailContract.type))),
  );
  return rows.at(0);
});

const createIntegration = Effect.fnUntraced(function* (userId: string) {
  const rows = yield* query((db) =>
    db
      .insert(integrations)
      .values({
        userId,
        type: gmailContract.type,
        displayName: "Gmail",
        status: "disconnected",
        config: "{}",
        contractVersion: gmailContract.version,
      })
      .returning({ id: integrations.id }),
  );
  return rows.at(0) ?? (yield* Effect.die(new Error("The integration was not saved")));
});

const open = Effect.fnUntraced(function* (
  integrationId: number,
  firstLogin: LoginKind = "automatic",
) {
  const { live, keepers } = yield* MailSync;
  const mailbox = yield* createLiveMailbox(integrationId, firstLogin);
  live.set(integrationId, mailbox);
  yield* FiberMap.run(keepers, integrationId, mailbox.keep);
});

/** Returns when nothing uses the mailbox or its state any more. */
const close = Effect.fnUntraced(function* (integrationId: number) {
  const { live, keepers } = yield* MailSync;
  yield* FiberMap.remove(keepers, integrationId);
  live.delete(integrationId);
});

/** So that nobody has to wait for a server that does not answer. */
const cancelConnecting = MailSync.use(({ connecting }) =>
  Effect.sync(() => {
    Deferred.doneUnsafe(connecting.cancelled, Effect.fail(new ConnectCancelled()));
    connecting.cancelled = Deferred.makeUnsafe();
  }),
);

const testKey = Effect.fnUntraced(function* (address: string, key: string) {
  const { provider, onError } = yield* MailSettings;
  const logins = yield* LoginLimit;
  // The connection that follows needs one too.
  const now = yield* Clock.currentTimeMillis;
  if (logins.getWait("user", now, 2) > 0 || !(yield* logins.take("user"))) {
    return yield* Effect.fail(createLoginLimitError(provider));
  }
  yield* connectMail({ provider, address, key, onError }).pipe(
    Effect.flatMap((test) => test.openAllMail),
    Effect.scoped,
    Effect.timeoutOrElse({
      duration: SIGN_IN_TIMEOUT,
      orElse: () => Effect.fail(toMailError(undefined, provider)),
    }),
  );
});

/**
 * The change is saved when this fails, so the user need not try again. It fails while another
 * program reads the database, so it goes on trying.
 */
const eraseRemoved = Effect.gen(function* () {
  const { credentials, onError } = yield* MailSettings;
  const { changes, eraser } = yield* MailSync;
  const eraseLater = Semaphore.withPermit(changes, credentials.eraseRemoved).pipe(
    Effect.retry(Schedule.spaced(ERASE_RETRY)),
    Effect.delay(ERASE_RETRY),
  );
  yield* FiberHandle.clear(eraser);
  yield* credentials.eraseRemoved.pipe(
    Effect.catchTag("CredentialsNotErased", (error) => {
      onError(error, { source: "mail_credentials" });
      return FiberHandle.run(eraser, eraseLater);
    }),
  );
});

const createCredential = Effect.fnUntraced(function* (key: string) {
  const { credentials, onError } = yield* MailSettings;
  return yield* Effect.try({
    try: () => credentials.create("mail", key),
    catch: (cause) => new CredentialKeyUnusable(cause),
  }).pipe(
    Effect.tapError(({ cause }) =>
      Effect.sync(() => onError(cause, { source: "mail_credentials" })),
    ),
  );
});

const connect = Effect.fnUntraced(function* (
  userId: string,
  { address, key: text, options }: ConnectMailboxInput,
  cancelled: Deferred.Deferred<never, ConnectCancelled>,
) {
  const { provider, credentials } = yield* MailSettings;
  const key = provider.parseKey(text) ?? (yield* Effect.fail(new MailKeyInvalid()));

  const existing = yield* findIntegration(userId);
  const previous = existing && (yield* findMailbox(existing.id))?.mailbox;
  const mailboxName = provider.getMailboxName(address);
  if (previous && provider.getMailboxName(previous.address) !== mailboxName) {
    return yield* Effect.fail(new MailboxExists(previous.address));
  }

  yield* Effect.raceFirst(Deferred.await(cancelled), testKey(address, key));

  const save = Effect.gen(function* () {
    yield* ensureIntegrationSchema(gmailContract);
    const { id } = existing ?? (yield* createIntegration(userId));
    // First, because it fails when the key file is damaged. The previous password then stays in use.
    const credential = yield* createCredential(key);
    yield* close(id);

    const lastAddress = existing?.lastAddress ?? null;
    const isKnown = lastAddress !== null && provider.getMailboxName(lastAddress) === mailboxName;
    yield* query((db) =>
      db.batch([
        credential.insert(db),
        ...(previous
          ? [
              db
                .update(imapMailboxes)
                .set({ address, credentialId: credential.id })
                .where(eq(imapMailboxes.integrationId, id)),
              ...credentials.remove(db, previous.credentialId),
            ]
          : [
              db
                .insert(imapMailboxes)
                .values({ integrationId: id, address, credentialId: credential.id }),
            ]),
        db
          .update(integrations)
          .set({
            status: "syncing",
            lastSyncError: null,
            lastAddress: address,
            // Another mailbox has nothing to go on with, so it starts with a first import.
            ...(isKnown ? {} : { lastSyncAt: null }),
            contractVersion: gmailContract.version,
            ...(options ? { config: JSON.stringify(options) } : {}),
          })
          .where(eq(integrations.id, id)),
      ]),
    ).pipe(
      // Also when this fails, because then the previous key still works.
      Effect.ensuring(open(id, "user")),
    );
    if (previous) {
      yield* eraseRemoved;
    }
    return id;
  });
  return yield* Effect.uninterruptible(save);
});

const disconnect = Effect.fnUntraced(function* (integrationId: number) {
  const { credentials } = yield* MailSettings;
  const found = yield* findMailbox(integrationId);
  yield* close(integrationId);
  yield* query((db) =>
    db.batch([
      db
        .update(integrations)
        .set({ status: "disconnected", lastSyncError: null })
        .where(eq(integrations.id, integrationId)),
      db.delete(imapMailboxes).where(eq(imapMailboxes.integrationId, integrationId)),
      ...(found ? credentials.remove(db, found.mailbox.credentialId) : []),
    ]),
  ).pipe(Effect.onError(() => (found ? open(integrationId) : Effect.void)));
  yield* eraseRemoved;
}, Effect.uninterruptible);

/** Connects to the mailboxes. Not part of the layer, because it is for after the cleanup at startup. */
export const startMailboxes = Effect.gen(function* () {
  const logins = yield* LoginLimit;
  yield* logins.load;
  for (const id of yield* listMailboxIds()) {
    yield* open(id);
  }
});

/** Closes all mailboxes, and waits for that. */
export const stopMailboxes = Effect.gen(function* () {
  const { live, keepers, changes, eraser } = yield* MailSync;
  yield* cancelConnecting;
  const stop = Effect.andThen(FiberHandle.clear(eraser), FiberMap.clear(keepers));
  yield* Semaphore.withPermit(changes, stop);
  live.clear();
});

/**
 * Tests the key, stores it and starts the import. Returns the ID of the integration. For a mailbox
 * that is connected, or was before, it goes on where it stopped.
 */
export const connectMailbox = Effect.fn("connectMailbox")(function* (
  userId: string,
  input: ConnectMailboxInput,
) {
  const { changes, connecting } = yield* MailSync;
  return yield* Semaphore.withPermit(changes, connect(userId, input, connecting.cancelled));
});

/** Deletes the key and the state of the sync. The imported mail stays. */
export const disconnectMailbox = Effect.fn("disconnectMailbox")(function* (integrationId: number) {
  const { changes } = yield* MailSync;
  yield* cancelConnecting;
  yield* Semaphore.withPermit(changes, disconnect(integrationId));
});

/** For the user, who wants to know how it went. Returns the ID of the recorded run. */
export const syncMailboxNow = Effect.fnUntraced(function* (integrationId: number) {
  const { live } = yield* MailSync;
  const mailbox = live.get(integrationId) ?? (yield* Effect.fail(new NotConnected()));
  yield* mailbox.waitUntilConnected;
  const run = yield* mailbox.sync(true);
  return yield* run.getId;
});

/**
 * Handles a `mailSyncJob`. Only fails when the job should run again: after trouble with the
 * connection, the next one starts with a sync of its own.
 */
export const runMailSyncJob = Effect.fnUntraced(function* ({
  integrationId,
}: {
  integrationId: number;
}) {
  const { live } = yield* MailSync;
  const mailbox = live.get(integrationId);
  if (mailbox) {
    yield* mailbox.sync(false).pipe(
      Effect.asVoid,
      Effect.catchTag(["SyncInterrupted", "NotConnected"], () => Effect.void),
      Effect.catchIf(isMailError, () => Effect.void),
    );
  }
});
