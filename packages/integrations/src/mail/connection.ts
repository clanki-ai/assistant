import { ImapFlow, type FetchQueryObject } from "imapflow";
import { z } from "zod";

import { MailError, toMailError } from "./errors.ts";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";

/** Of each header and each text of a message. What is longer is cut off. */
const MAX_HEADER_BYTES = 256 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** Servers end a wait after some 30 minutes, and some routers forget a silent connection sooner. */
const RENEW_IDLE_MS = 2 * 60_000;
const SILENCE_TIMEOUT_MS = 3 * 60_000;
export const SIGN_IN_TIMEOUT_MS = 30_000;

export type MailboxSnapshot = {
  /** Changes when the server numbers all messages anew. */
  uidValidity: string;
  /** Every message that arrives later gets this UID or a higher one. */
  uidNext: number;
  messageCount: number;
};

export type MessageRef = { uid: number; id: string; receivedAt: Date };

/** A part of a message, as the server describes it. Its fields are chosen by the sender. */
export type MessagePart = {
  part?: string;
  type: string;
  parameters?: Record<string, string>;
  encoding?: string;
  size?: number;
  disposition?: string;
  dispositionParameters?: Record<string, string>;
  childNodes?: MessagePart[];
};

export type MailMessage = MessageRef & { header: Buffer; structure: MessagePart };
export type MailSource = MessageRef & { source: Buffer };

/** Gmail's own ID of a message. Its API and web pages write the same number in hexadecimal. */
const gmailIdSchema = z
  .string()
  .regex(/^\d{1,20}$/)
  .transform((id) => BigInt(id).toString(16));
const uidSchema = z.number().int().positive();
const uidListSchema = z.array(uidSchema);
const messageRefSchema = z
  .object({ uid: uidSchema, emailId: gmailIdSchema, internalDate: z.date().catch(new Date(0)) })
  .transform(({ uid, emailId, internalDate }) => ({ uid, id: emailId, receivedAt: internalDate }));

const text = z.string().optional().catch(undefined);
const textRecord = z.record(z.string(), z.string()).optional().catch(undefined);
const messagePartSchema: z.ZodType<MessagePart> = z.lazy(() =>
  z.object({
    part: z
      .string()
      .regex(/^\d+(?:\.\d+)*$/)
      .optional()
      .catch(undefined),
    type: z.string().catch(""),
    parameters: textRecord,
    encoding: text,
    size: z.number().nonnegative().optional().catch(undefined),
    disposition: text,
    dispositionParameters: textRecord,
    childNodes: z.array(messagePartSchema).optional(),
  }),
);
const snapshotSchema = z
  .object({ uidValidity: z.bigint(), uidNext: uidSchema, exists: z.number().int().nonnegative() })
  .transform(({ uidValidity, uidNext, exists }) => ({
    uidValidity: String(uidValidity),
    uidNext,
    messageCount: exists,
  }));

export type MailConnection = Awaited<ReturnType<typeof connectMail>>;

export type ConnectMailOptions = {
  provider: MailProvider;
  address: string;
  key: string;
  /** Mail arrived or went. May be called many times for one change. */
  onChange?: () => void;
  /** Ends the connection, also while it is being made. */
  signal?: AbortSignal;
  /** For making the connection and signing in. */
  signInMs?: number;
  /** Trusts this certificate authority instead of the usual ones, for a server in a test. */
  ca?: string;
};

/**
 * Signs in to a mailbox and only reads it: every folder is opened read-only, so the server itself
 * refuses changes. All use of the IMAP library is in this file, and all its errors become a
 * `MailError`. While nothing else happens, the connection waits for news about all mail.
 */
export async function connectMail(options: ConnectMailOptions) {
  const { provider, address, key, onChange, signal, signInMs = SIGN_IN_TIMEOUT_MS, ca } = options;
  const client = new ImapFlow({
    host: provider.host,
    port: provider.port,
    secure: true,
    auth: { user: address, pass: key },
    // Said explicitly, so that `NODE_TLS_REJECT_UNAUTHORIZED` cannot turn it off.
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", ca },
    logger: false,
    // Otherwise it tells the version of the operating system.
    clientInfo: { name: "Clanki", version: false, vendor: false, os: false, "support-url": false },
    disableCompression: true,
    autoIdleDelay: 100,
    maxIdleTime: RENEW_IDLE_MS,
    socketTimeout: SILENCE_TIMEOUT_MS,
    connectionTimeout: 20_000,
    // A list of all UIDs is one line, of up to 11 bytes per message.
    maxLineLength: 32 * 1024 * 1024,
    maxLiteralSize: 2 * MAX_TEXT_BYTES,
    maxResponseSize: 40 * 1024 * 1024,
    maxResponseTokens: 200_000,
  });

  let end: (error: MailError | null) => void;
  /** Settles once, when the connection has ended for whatever reason. */
  const ended = new Promise<MailError | null>((resolve) => {
    end = resolve;
  });
  let lastError: MailError | null = null;
  client.on("error", (error) => {
    lastError ??= toMailError(error, provider);
  });
  const close = () => client.close();
  const isClosed = () => client.isClosed;
  signal?.addEventListener("abort", close, { once: true });
  client.on("close", () => {
    signal?.removeEventListener("abort", close);
    end(lastError);
  });

  /** Runs one step. Fails when the connection ends, whatever the library makes of that. */
  async function run<T>(step: () => Promise<T>): Promise<T> {
    if (isClosed()) {
      // Not `lastError`: it is about an earlier step, such as reading another message.
      throw toMailError(undefined, provider);
    }
    try {
      const result = await step();
      if (isClosed()) {
        throw lastError ?? new Error("The connection ended");
      }
      return result;
    } catch (error) {
      throw toMailError(error, provider);
    }
  }

  const timer = setTimeout(close, signInMs);
  const folders = await run(async () => {
    signal?.throwIfAborted();
    await client.connect();
    return client.list();
  })
    .catch((error: unknown) => {
      close();
      throw error;
    })
    .finally(() => clearTimeout(timer));
  const findFolder = (use: string) => folders.find(({ specialUse }) => specialUse === use)?.path;
  const allMail = findFolder(String.raw`\All`);
  if (allMail === undefined || !client.capabilities.has("X-GM-EXT-1")) {
    close();
    throw new MailError({
      code: "mail_setup_incomplete",
      message: `Clanki cannot see all mail. In ${provider.name}, open Settings, then Labels, and turn on "Show in IMAP" for All Mail.`,
    });
  }
  client.on("exists", ({ path }) => {
    if (path === allMail) {
      onChange?.();
    }
  });
  client.on("expunge", ({ path }) => {
    if (path === allMail) {
      onChange?.();
    }
  });

  /** Reads one message. Null when it is gone. */
  async function fetchOne(uid: number, query: FetchQueryObject) {
    const message = await run(() => client.fetchOne(String(uid), query, { uid: true }));
    return typeof message === "object" ? message : null;
  }

  async function search(query: Parameters<typeof client.search>[0]): Promise<number[]> {
    const uids = await run(() => client.search(query, { uid: true }));
    // It answers `false` when the server refuses. That must not look like an empty mailbox.
    return uidListSchema.parse(uids).toSorted((a, b) => a - b);
  }

  async function* listMessages(range: string): AsyncGenerator<MessageRef> {
    const query = { uid: true, internalDate: true };
    try {
      for await (const message of client.fetch(range, query)) {
        yield messageRefSchema.parse(message);
      }
      if (isClosed()) {
        throw lastError ?? new Error("The connection ended");
      }
    } catch (error) {
      throw toMailError(error, provider);
    }
  }

  return {
    ended,

    /** Bytes received since the last call. */
    takeReceivedBytes: () => client.stats(true).received,

    close,

    /** Opens all mail, which leaves out spam and the bin. The other methods read from there. */
    async openAllMail(): Promise<MailboxSnapshot> {
      const mailbox = await run(() => client.mailboxOpen(allMail, { readOnly: true }));
      return snapshotSchema.parse(mailbox);
    },

    /** From `uid`, in the order in which they arrived. */
    async listUidsFrom(uid: number): Promise<number[]> {
      // `*` is the last message, so this range always has one, even when it is older.
      return (await search({ uid: `${uid}:*` })).filter((found) => found >= uid);
    },

    /** The UID of the oldest message that the server shows. */
    async findOldestUid(): Promise<number | null> {
      // oxlint-disable-next-line eslint/no-unreachable-loop -- takes the first and ends the listing
      for await (const { uid } of listMessages("1")) {
        return uid;
      }
      return null;
    },

    async findUid(id: string): Promise<number | null> {
      const uids = await search({ emailId: BigInt(`0x${id}`).toString() });
      return uids.at(-1) ?? null;
    },

    /** The newest messages first, or the newest that match a search as in the Gmail search box. */
    async listNewestUids(limit: number, query?: string): Promise<number[]> {
      if (query !== undefined) {
        return (await search({ gmraw: query })).slice(-limit).toReversed();
      }
      const { messageCount } = await this.openAllMail();
      const uids: number[] = [];
      if (messageCount > 0) {
        for await (const { uid } of listMessages(`${Math.max(1, messageCount - limit + 1)}:*`)) {
          uids.push(uid);
        }
      }
      return uids.toReversed();
    },

    listAllMessages: () => listMessages("1:*"),

    /**
     * The IDs of all messages in the bin and in spam. Null when the server hides one of them.
     * Ends with all mail open again.
     */
    async listDiscardedIds(): Promise<Set<string> | null> {
      const discarded = [findFolder(String.raw`\Trash`), findFolder(String.raw`\Junk`)];
      const ids = new Set<string>();
      for (const folder of discarded) {
        if (folder === undefined) {
          return null;
        }
        const { exists } = await run(() => client.mailboxOpen(folder, { readOnly: true }));
        if (exists > 0) {
          for await (const { id } of listMessages("1:*")) {
            ids.add(id);
          }
        }
      }
      await this.openAllMail();
      return ids;
    },

    /** Only what Gmail itself says about a message, so its sender cannot make this fail. */
    async findMessage(uid: number): Promise<MessageRef | null> {
      const message = await fetchOne(uid, { uid: true, internalDate: true });
      return message && messageRefSchema.parse(message);
    },

    /**
     * Reads where the texts are, without the files that are attached. A sender can make that
     * description too large to read, which ends the connection. `readSource` has no such answer.
     */
    async readMessage(uid: number): Promise<MailMessage | null> {
      const message = await fetchOne(uid, {
        uid: true,
        internalDate: true,
        bodyStructure: true,
        bodyParts: [{ key: "HEADER", start: 0, maxLength: MAX_HEADER_BYTES }],
      });
      return (
        message && {
          ...messageRefSchema.parse(message),
          header: message.headers ?? Buffer.alloc(0),
          structure: messagePartSchema.parse(message.bodyStructure ?? { type: "" }),
        }
      );
    },

    /** Returns the start of one part, still in the encoding of the message. */
    async readPart(uid: number, part: string): Promise<Buffer | null> {
      const message = await fetchOne(uid, {
        uid: true,
        bodyParts: [{ key: part, start: 0, maxLength: MAX_TEXT_BYTES }],
      });
      return message?.bodyParts?.get(part) ?? null;
    },

    /** Returns the start of a message as it was sent, with whatever is attached. */
    async readSource(uid: number): Promise<MailSource | null> {
      const message = await fetchOne(uid, {
        uid: true,
        internalDate: true,
        source: { start: 0, maxLength: MAX_TEXT_BYTES },
      });
      return (
        message && {
          ...messageRefSchema.parse(message),
          source: message.source ?? Buffer.alloc(0),
        }
      );
    },
  };
}
