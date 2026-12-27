import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import { ImapFlow, type FetchMessageObject, type FetchQueryObject } from "imapflow";

import { createMailError, ifValid, isLibraryError, toMailError, type MailError } from "./errors.ts";
import type { ReportError } from "@clanki/contracts/errors";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";
import { positiveIntSchema, recordOf, withDefault } from "@clanki/contracts/schema";

/** Of each header and each text of a message. What is longer is cut off. */
const MAX_HEADER_BYTES = 256 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** Servers end a wait after some 30 minutes, and some routers forget a silent connection sooner. */
const RENEW_IDLE_MS = 2 * 60_000;
const SILENCE_TIMEOUT_MS = 3 * 60_000;
export const SIGN_IN_TIMEOUT = "30 seconds";

export type MailboxSnapshot = {
  /** Changes when the server numbers all messages anew. */
  uidValidity: string;
  /** Every message that arrives later gets this UID or a higher one. */
  uidNext: number;
  messageCount: number;
};

type MessageRef = { uid: number; id: string; receivedAt: Date };

/** A part of a message, as the server describes it. Its fields are chosen by the sender. */
export type MessagePart = {
  part?: string;
  type: string;
  parameters?: Record<string, string>;
  encoding?: string;
  size?: number;
  disposition?: string;
  dispositionParameters?: Record<string, string>;
  childNodes?: readonly MessagePart[];
};

/** `structure` is null when the library cannot read it, such as one that nests too deep. */
export type MailMessage = MessageRef & { header: Buffer; structure: MessagePart | null };
export type MailSource = MessageRef & { source: Buffer };

const readUids = Schema.decodeUnknownSync(Schema.Array(positiveIntSchema));

const readMessageFields = Schema.decodeUnknownSync(
  Schema.Struct({
    uid: positiveIntSchema,
    emailId: Schema.String.check(Schema.isPattern(/^\d{1,20}$/)),
    internalDate: ifValid(Schema.Date),
  }),
);

function readMessageRef(message: unknown): MessageRef {
  const { uid, emailId, internalDate = new Date(0) } = readMessageFields(message);
  // Gmail's API and web pages write the same number in hexadecimal.
  return { uid, id: BigInt(emailId).toString(16), receivedAt: internalDate };
}

const text = ifValid(Schema.String);
const textRecord = ifValid(recordOf(Schema.String));
const messagePartSchema = Schema.Struct({
  part: ifValid(Schema.String.check(Schema.isPattern(/^\d+(?:\.\d+)*$/))),
  type: withDefault(Schema.String, "").pipe(Schema.catchDecoding(() => Effect.succeedSome(""))),
  parameters: textRecord,
  encoding: text,
  size: ifValid(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  disposition: text,
  dispositionParameters: textRecord,
  childNodes: Schema.optionalKey(
    Schema.Array(Schema.suspend((): Schema.Codec<MessagePart, unknown> => messagePartSchema)),
  ),
});
const readMessagePart = Schema.decodeUnknownSync(messagePartSchema);

const readSnapshot = Schema.decodeUnknownSync(
  Schema.Struct({
    uidValidity: Schema.BigInt,
    uidNext: positiveIntSchema,
    exists: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
);

export type ConnectMailOptions = {
  provider: MailProvider;
  address: string;
  key: string;
  /** Mail arrived or went. May be called many times for one change. */
  onChange?: () => void;
  onError: ReportError;
};

/**
 * Signs in to a mailbox and only reads it: every folder is opened read-only, so the server itself
 * refuses changes. All use of the IMAP library is in this file. Whatever goes wrong there becomes a
 * `MailError`, after which the connection must not be used any more. While nothing else happens, the
 * connection waits for news about all mail.
 *
 * It closes with its scope. Interrupting one of its steps closes it too, because a command that was
 * sent cannot be taken back.
 */
const signIn = Effect.fnUntraced(function* (options: ConnectMailOptions) {
  const { provider, address, key, onChange, onError } = options;
  const ended = yield* Deferred.make<MailError | null>();
  let lastError: MailError | null = null;

  const client = yield* Effect.acquireRelease(
    Effect.sync(() => {
      const created = new ImapFlow({
        host: provider.host,
        port: provider.port,
        secure: true,
        auth: { user: address, pass: key },
        // Said explicitly, so that `NODE_TLS_REJECT_UNAUTHORIZED` cannot turn it off.
        tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
        logger: false,
        // Otherwise it tells the version of the operating system.
        clientInfo: {
          name: "Clanki",
          version: false,
          vendor: false,
          os: false,
          "support-url": false,
        },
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
      created.on("error", (error) => {
        lastError ??= toMailError(error, provider);
      });
      created.on("close", () => {
        Deferred.doneUnsafe(ended, Effect.succeed(lastError));
      });
      return created;
    }),
    (created) => Effect.sync(() => created.close()),
  );
  const close = Effect.sync(() => client.close());
  const isClosed = () => client.isClosed;

  /**
   * Runs one step, and reads its answer. Fails when the connection ends, whatever the library makes of
   * that. A mistake in the library, or an answer that nobody expected, is reported at once. It says
   * nothing about the mailbox or the message, so another connection may do better.
   */
  const step = Effect.fnUntraced(
    function* <T>(run: () => Promise<T>) {
      if (isClosed()) {
        // Not `lastError`: it is about an earlier step, such as reading another message.
        return yield* Effect.fail(toMailError(undefined, provider));
      }
      const result = yield* Effect.promise(run).pipe(
        Effect.catchDefect((error) => {
          if (isClosed()) {
            // It tells why the connection ended. The library only says here that it did.
            return Effect.fail(lastError ?? toMailError(error, provider));
          }
          if (isLibraryError(error)) {
            return Effect.fail(toMailError(error, provider));
          }
          onError(describeMistake(error), { source: "mail_connection" });
          return Effect.fail(toMailError(undefined, provider));
        }),
      );
      if (isClosed()) {
        return yield* Effect.fail(lastError ?? toMailError(undefined, provider));
      }
      return result;
    },
    Effect.onInterrupt(() => close),
  );

  const folders = yield* step(async () => {
    await client.connect();
    return client.list();
  });
  const findFolder = (use: string) => folders.find(({ specialUse }) => specialUse === use)?.path;
  const allMail = findFolder(String.raw`\All`);
  if (allMail === undefined || !client.capabilities.has("X-GM-EXT-1")) {
    return yield* Effect.fail(
      createMailError({
        code: "mail_setup_incomplete",
        message: `Clanki cannot see all mail. In ${provider.name}, open Settings, then Labels, and turn on "Show in IMAP" for All Mail.`,
      }),
    );
  }
  for (const event of ["exists", "expunge"] as const) {
    client.on(event, ({ path }) => {
      if (path === allMail) {
        onChange?.();
      }
    });
  }

  /** Reads one message. Null when it is gone. */
  const fetchOne = <T>(
    uid: number,
    query: FetchQueryObject,
    readAnswer: (message: FetchMessageObject) => T,
  ) =>
    step(async () => {
      const message = await client.fetchOne(String(uid), query, { uid: true });
      return typeof message === "object" ? readAnswer(message) : null;
    });

  const search = (query: Parameters<typeof client.search>[0]) =>
    step(async () => {
      const uids = await client.search(query, { uid: true });
      // It answers `false` when the server refuses. That must not look like an empty mailbox.
      return readUids(uids).toSorted((a, b) => a - b);
    });

  /** Hands over one message at a time, because a mailbox can have very many. */
  const visitMessages = (
    range: string,
    visit: (message: MessageRef) => void,
  ): Effect.Effect<void, MailError> =>
    step(async () => {
      for await (const message of client.fetch(range, { uid: true, internalDate: true })) {
        // When a flag changes meanwhile, the server tells that in between, without this ID.
        if (message.emailId !== undefined) {
          visit(readMessageRef(message));
        }
      }
    });

  const listUids = Effect.fnUntraced(function* (range: string) {
    const uids: number[] = [];
    yield* visitMessages(range, ({ uid }) => {
      uids.push(uid);
    });
    return uids;
  });

  /** Opens all mail, which leaves out spam and the bin. The other methods read from there. */
  const openAllMail: Effect.Effect<MailboxSnapshot, MailError> = step(async () => {
    const opened = readSnapshot(await client.mailboxOpen(allMail, { readOnly: true }));
    const { uidValidity, uidNext, exists } = opened;
    return { uidValidity: String(uidValidity), uidNext, messageCount: exists };
  });

  return {
    /** Settles once, when the connection has ended for whatever reason. */
    ended: Deferred.await(ended),

    /** Bytes received since the last call. */
    takeReceivedBytes: () => client.stats(true).received,

    close,
    openAllMail,

    /** From `uid`, in the order in which they arrived. */
    listUidsFrom: (uid: number): Effect.Effect<number[], MailError> =>
      // `*` is the last message, so this range always has one, even when it is older.
      Effect.map(search({ uid: `${uid}:*` }), (uids) => uids.filter((found) => found >= uid)),

    /** The UID of the oldest message that the server shows. */
    findOldestUid: Effect.map(listUids("1"), (uids) => uids.at(0) ?? null),

    findUid: (id: string): Effect.Effect<number | null, MailError> =>
      Effect.map(search({ emailId: BigInt(`0x${id}`).toString() }), (uids) => uids.at(-1) ?? null),

    /** The newest messages first, or the newest that match a search as in the Gmail search box. */
    listNewestUids: Effect.fnUntraced(function* (limit: number, query?: string) {
      if (query !== undefined) {
        return (yield* search({ gmraw: query })).slice(-limit).toReversed();
      }
      const { messageCount } = yield* openAllMail;
      if (messageCount === 0) {
        return [];
      }
      return (yield* listUids(`${Math.max(1, messageCount - limit + 1)}:*`)).toReversed();
    }),

    visitAllMessages: (visit: (message: MessageRef) => void) => visitMessages("1:*", visit),

    /**
     * The IDs of all messages in the bin and in spam. Null when the server hides one of them.
     * All mail is open again after it.
     */
    listDiscardedIds: Effect.gen(function* () {
      const bin = findFolder(String.raw`\Trash`);
      const spam = findFolder(String.raw`\Junk`);
      if (bin === undefined || spam === undefined) {
        return null;
      }
      const ids = new Set<string>();
      for (const folder of [bin, spam]) {
        const { exists } = yield* step(async () => client.mailboxOpen(folder, { readOnly: true }));
        if (exists > 0) {
          yield* visitMessages("1:*", ({ id }) => {
            ids.add(id);
          });
        }
      }
      yield* openAllMail;
      return ids;
    }),

    /** Only what Gmail itself says about a message, so its sender cannot make this fail. */
    findMessage: (uid: number): Effect.Effect<MessageRef | null, MailError> =>
      fetchOne(uid, { uid: true, internalDate: true }, (message) => readMessageRef(message)),

    /**
     * Reads where the texts are, without the files that are attached. A sender can make that
     * description too large to read, which ends the connection. `readSource` has no such answer.
     */
    readMessage: (uid: number): Effect.Effect<MailMessage | null, MailError> =>
      fetchOne(
        uid,
        {
          uid: true,
          internalDate: true,
          bodyStructure: true,
          bodyParts: [{ key: "HEADER", start: 0, maxLength: MAX_HEADER_BYTES }],
        },
        (message) => ({
          ...readMessageRef(message),
          header: message.headers ?? Buffer.alloc(0),
          structure: message.bodyStructure ? readMessagePart(message.bodyStructure) : null,
        }),
      ),

    /** Returns the start of one part, still in the encoding of the message. */
    readPart: (uid: number, part: string): Effect.Effect<Buffer | null, MailError> =>
      fetchOne(
        uid,
        { uid: true, bodyParts: [{ key: part, start: 0, maxLength: MAX_TEXT_BYTES }] },
        (message) => message.bodyParts?.get(part) ?? null,
      ),

    /** Returns the start of a message as it was sent, with whatever is attached. */
    readSource: (uid: number): Effect.Effect<MailSource | null, MailError> =>
      fetchOne(
        uid,
        { uid: true, internalDate: true, source: { start: 0, maxLength: MAX_TEXT_BYTES } },
        (message) => ({
          ...readMessageRef(message),
          source: message.source ?? Buffer.alloc(0),
        }),
      ),
  };
});

/** Without the error itself, for the same reason as `MailError`. */
function describeMistake(error: unknown): Error {
  const name = error instanceof Error ? error.constructor.name : typeof error;
  return new Error(`The mail library failed with a ${name}`);
}

export type MailConnection = Effect.Success<ReturnType<typeof signIn>>;

/** The way to a mail service. Tests replace it, because nothing else there needs a network. */
export class MailServer extends Context.Service<
  MailServer,
  {
    readonly connect: (
      options: ConnectMailOptions,
    ) => Effect.Effect<MailConnection, MailError, Scope.Scope>;
  }
>()("@clanki/integrations/mail/MailServer") {
  static readonly layer = Layer.succeed(this, { connect: signIn });
}

/** Signs in, or gives up on a server that does not answer. */
export const connectMail = (options: ConnectMailOptions) =>
  MailServer.use(({ connect }) => connect(options)).pipe(
    Effect.timeoutOrElse({
      duration: SIGN_IN_TIMEOUT,
      orElse: () => Effect.fail(toMailError(undefined, options.provider)),
    }),
  );
