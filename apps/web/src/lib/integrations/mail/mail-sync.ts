import { and, eq } from "drizzle-orm";

import { getDb } from "@clanki/db";
import { imapMailboxes, integrations } from "@clanki/db/schema";
import { AppError } from "@clanki/contracts/errors";

import { gmailContract } from "../contracts/gmail.ts";
import { ensureIntegrationSchema } from "../schema.ts";
import { connectMail, SIGN_IN_TIMEOUT_MS } from "./connection.ts";
import {
  createLoginLimitError,
  keepMailbox,
  type LiveMailbox,
  type MailSettings,
} from "./live-mailbox.ts";
import { createLoginLimit } from "./login-limit.ts";
import { findMailbox, listMailboxIds } from "./store.ts";
import type { ConnectMailboxInput } from "@clanki/contracts/integrations/mail/types";

export type MailSyncOptions = Omit<MailSettings, "logins"> & {
  logins?: MailSettings["logins"];
  /** For the test of a key, from the first byte until all mail is open. */
  signInMs?: number;
  /** Until the next try to erase what another program kept in use. */
  eraseRetryMs?: number;
};

export type MailSync = ReturnType<typeof createMailSync>;

async function findIntegration(userId: string) {
  const rows = await getDb()
    .select({ id: integrations.id, lastAddress: integrations.lastAddress })
    .from(integrations)
    .where(and(eq(integrations.userId, userId), eq(integrations.type, gmailContract.type)));
  return rows.at(0);
}

async function createIntegration(userId: string) {
  const rows = await getDb()
    .insert(integrations)
    .values({
      userId,
      type: gmailContract.type,
      displayName: "Gmail",
      status: "disconnected",
      config: "{}",
      contractVersion: gmailContract.version,
    })
    .returning({ id: integrations.id });
  const created = rows.at(0);
  if (!created) {
    throw new AppError("The mailbox could not be saved", "internal_error", 500);
  }
  return created;
}

/** Connects and disconnects mailboxes, and keeps the connected ones up to date. */
export function createMailSync({
  signInMs = SIGN_IN_TIMEOUT_MS,
  logins = createLoginLimit(),
  eraseRetryMs = 30_000,
  ...others
}: MailSyncOptions) {
  const settings: MailSettings = { ...others, logins };
  const { provider, credentials, onError, ca } = settings;
  const live = new Map<number, LiveMailbox>();
  let lastChange: Promise<unknown> = Promise.resolve();
  let connecting = new AbortController();
  let eraseTimer: NodeJS.Timeout | undefined;

  /** Connecting and disconnecting take several steps, which must not mix. */
  function oneAtATime<T>(change: () => Promise<T>): Promise<T> {
    const result = lastChange.then(change);
    lastChange = result.catch(() => undefined);
    return result;
  }

  async function close(integrationId: number) {
    await live.get(integrationId)?.stop();
    live.delete(integrationId);
  }

  /** So that nobody has to wait for a server that does not answer. */
  function cancelConnecting() {
    connecting.abort();
    connecting = new AbortController();
  }

  async function testKey(address: string, key: string, cancelled: AbortSignal) {
    // The connection that follows needs one too.
    if (logins.getWait("user", 2) > 0 || !(await logins.take("user"))) {
      throw createLoginLimitError(provider);
    }
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(signInMs)]);
    const test = await connectMail({ provider, address, key, signal, ca });
    try {
      await test.openAllMail();
    } finally {
      test.close();
    }
  }

  /**
   * The change is saved when this fails, so the user need not try again. It fails while another
   * program reads the database, so it goes on trying.
   */
  async function eraseRemoved(isRetry = false) {
    clearTimeout(eraseTimer);
    try {
      await credentials.eraseRemoved();
    } catch (error) {
      if (!isRetry) {
        onError(error, { source: "mail_credentials" });
      }
      eraseTimer = setTimeout(
        () => void oneAtATime(() => eraseRemoved(true)),
        eraseRetryMs,
      ).unref();
    }
  }

  function createCredential(key: string) {
    try {
      return credentials.create("mail", key);
    } catch (error) {
      onError(error, { source: "mail_credentials" });
      // It says which file is the problem, and what to do about it.
      const reason = error instanceof Error ? error.message : "The password could not be stored.";
      throw new AppError(reason, "credential_key_unusable", 500, { cause: error });
    }
  }

  async function connect(
    userId: string,
    { address, key: text, options }: ConnectMailboxInput,
    cancelled: AbortSignal,
  ) {
    const key = provider.parseKey(text);
    if (key === null) {
      throw new AppError(
        "An app password has 16 letters, in four groups of four. Your normal password does not work here.",
        "mail_key_invalid",
        422,
      );
    }

    const existing = await findIntegration(userId);
    const previous = existing && (await findMailbox(existing.id))?.mailbox;
    const mailboxName = provider.getMailboxName(address);
    if (previous && provider.getMailboxName(previous.address) !== mailboxName) {
      throw new AppError(
        `${previous.address} is connected already. Disconnect it before you connect another mailbox.`,
        "mailbox_exists",
        409,
      );
    }

    try {
      cancelled.throwIfAborted();
      await testKey(address, key, cancelled);
      cancelled.throwIfAborted();
    } catch (error) {
      throw cancelled.aborted
        ? new AppError("Connecting was cancelled.", "mail_connect_cancelled", 409)
        : error;
    }

    await ensureIntegrationSchema(gmailContract);
    const { id } = existing ?? (await createIntegration(userId));
    // First, because it fails when the key file is damaged. The previous password then stays in use.
    const credential = createCredential(key);
    await close(id);

    const db = getDb();
    const lastAddress = existing?.lastAddress ?? null;
    const isKnown = lastAddress !== null && provider.getMailboxName(lastAddress) === mailboxName;
    const save = previous
      ? [
          db
            .update(imapMailboxes)
            .set({ address, credentialId: credential.id })
            .where(eq(imapMailboxes.integrationId, id)),
          ...credentials.remove(previous.credentialId),
        ]
      : [
          db
            .insert(imapMailboxes)
            .values({ integrationId: id, address, credentialId: credential.id }),
        ];
    // Also when this fails, because then the previous key still works.
    const resume = () => {
      live.set(id, keepMailbox(id, settings, "user"));
    };
    await db
      .batch([
        credential.insert,
        ...save,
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
      ])
      .finally(resume);
    if (previous) {
      await eraseRemoved();
    }
    return id;
  }

  async function disconnect(integrationId: number) {
    const found = await findMailbox(integrationId);
    await close(integrationId);
    const db = getDb();
    const save = db.batch([
      db
        .update(integrations)
        .set({ status: "disconnected", lastSyncError: null })
        .where(eq(integrations.id, integrationId)),
      db.delete(imapMailboxes).where(eq(imapMailboxes.integrationId, integrationId)),
      ...(found ? credentials.remove(found.mailbox.credentialId) : []),
    ]);
    await save.catch((error: unknown) => {
      if (found) {
        live.set(integrationId, keepMailbox(integrationId, settings));
      }
      throw error;
    });
    await eraseRemoved();
  }

  function requireLive(integrationId: number): LiveMailbox {
    const mailbox = live.get(integrationId);
    if (!mailbox) {
      throw new AppError("Connect Gmail first.", "integration_not_connected", 409);
    }
    return mailbox;
  }

  return {
    async start(): Promise<void> {
      await logins.load();
      for (const id of await listMailboxIds()) {
        live.set(id, keepMailbox(id, settings));
      }
    },

    async stop(): Promise<void> {
      cancelConnecting();
      await lastChange;
      clearTimeout(eraseTimer);
      await Promise.all([...live.keys()].map((id) => close(id)));
    },

    /**
     * Tests the key, stores it and starts the import. Returns the ID of the integration. For a
     * mailbox that is connected, or was before, it goes on where it stopped.
     */
    connect(userId: string, input: ConnectMailboxInput): Promise<number> {
      const { signal } = connecting;
      return oneAtATime(() => connect(userId, input, signal));
    },

    /** Deletes the key and the state of the sync. The imported mail stays. */
    disconnect(integrationId: number): Promise<void> {
      cancelConnecting();
      return oneAtATime(() => disconnect(integrationId));
    },

    /** For the user, who wants to know how it went. Returns the ID of the recorded run. */
    async syncNow(integrationId: number): Promise<number> {
      const mailbox = requireLive(integrationId);
      await mailbox.waitUntilConnected();
      const runId = await mailbox.sync({ isRequested: true });
      if (runId === null) {
        throw new AppError("The sync was interrupted. Try again.", "sync_interrupted", 503);
      }
      return runId;
    },

    /** Handles a `mailSyncJob`. */
    async runJob({ integrationId }: { integrationId: number }, signal: AbortSignal): Promise<void> {
      await live.get(integrationId)?.sync({ isRequested: false, signal });
    },
  };
}
