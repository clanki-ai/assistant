import { isDeepStrictEqual } from "node:util";

import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";
import { mcpCatalog, type McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { parseJsonRecord } from "@clanki/contracts/parse";
import { topics } from "@clanki/contracts/topics";
import { type Database, query } from "@clanki/db/service";
import { mcpServers, mcpTools } from "@clanki/db/schema";
import { announce } from "@clanki/db/changes";

import { type Access, createAccess, type Grant, grantSchema } from "./access.ts";
import { callServerTool, type McpTool, readServer, type ServerContent } from "./connection.ts";
import { type McpError, McpServerNotFound, McpSignInNeeded, McpToolNotFound } from "./errors.ts";
import { McpSettings } from "./settings.ts";

const ERASE_RETRY = "30 seconds";

export class McpServers extends Context.Service<
  McpServers,
  {
    /** For the steps of one change. Nothing waits for a server while it holds this. */
    readonly changes: Semaphore.Semaphore;
    readonly checks: FiberMap.FiberMap<string, unknown, never>;
    readonly calls: FiberSet.FiberSet;
    /** By server. Its access is used once at a time: many refresh tokens work only once. */
    readonly turns: Map<string, Semaphore.Semaphore>;
    readonly eraser: FiberHandle.FiberHandle;
  }
>()("@clanki/mcp/McpServers") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      changes: Semaphore.make(1),
      checks: FiberMap.make<string, unknown, never>(),
      calls: FiberSet.make(),
      turns: Effect.sync(() => new Map<string, Semaphore.Semaphore>()),
      eraser: FiberHandle.make(),
    }),
  );
}

type StoredServer = typeof mcpServers.$inferSelect;

const findServer = Effect.fnUntraced(function* (id: string) {
  const rows = yield* query((db) => db.select().from(mcpServers).where(eq(mcpServers.id, id)));
  return rows.at(0) ?? null;
});

export const requireStoredServer = Effect.fnUntraced(function* (id: string, userId: string) {
  const server = yield* findServer(id);
  return server?.userId === userId ? server : yield* Effect.fail(new McpServerNotFound());
});

export const listStoredServers = (userId: string) =>
  query((db) =>
    db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.userId, userId))
      .orderBy(asc(mcpServers.createdAt), asc(mcpServers.id)),
  );

/** Without what makes no difference to where it leads, such as a slash at the end. */
function toPlace(url: string): string {
  const { host, pathname } = new URL(url);
  return host + pathname.replace(/\/+$/, "");
}

export const findCatalogEntry = (url: string) =>
  mcpCatalog.find((entry) => toPlace(entry.url) === toPlace(url));

/** A server can be from before its address was in the catalog. */
export const getCatalogId = ({ catalogId, url }: Pick<StoredServer, "catalogId" | "url">) =>
  catalogId ?? findCatalogEntry(url)?.id ?? null;

const findEntry = (server: Pick<StoredServer, "catalogId" | "url">) =>
  mcpCatalog.find(({ id }) => id === getCatalogId(server)) ?? null;

/** Without the address, whose query can hold a key. */
export const listServers = Effect.fnUntraced(function* (userId: string) {
  const servers = yield* listStoredServers(userId);
  const tools = yield* query((db) =>
    db
      .select({
        serverId: mcpTools.serverId,
        name: mcpTools.name,
        description: mcpTools.description,
        readOnly: mcpTools.readOnly,
        approval: mcpTools.approval,
        changedSinceAllowed: mcpTools.changedSinceAllowed,
      })
      .from(mcpTools)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpTools.serverId))
      .where(eq(mcpServers.userId, userId))
      .orderBy(asc(mcpTools.name)),
  );
  return servers.map(({ id, name, url, catalogId, status, lastError }): McpServerRecord => ({
    id,
    name,
    host: new URL(url).host,
    catalogId: getCatalogId({ catalogId, url }),
    status,
    lastError,
    tools: tools
      .filter(({ serverId }) => serverId === id)
      .map(({ name: tool, description, readOnly, approval, changedSinceAllowed }) => ({
        name: tool,
        description,
        isReadOnly: readOnly ?? false,
        approval,
        changedSinceAllowed,
      })),
  }));
});

export const requireServer = Effect.fnUntraced(function* (id: string, userId: string) {
  const servers = yield* listServers(userId);
  return (
    servers.find((server) => server.id === id) ?? (yield* Effect.fail(new McpServerNotFound()))
  );
});

/** Fails while another program reads the database. The change itself is saved by then. */
const eraseRemoved = Effect.gen(function* () {
  const { credentials, onError } = yield* McpSettings;
  const { changes, eraser } = yield* McpServers;
  const eraseLater = Semaphore.withPermit(changes, credentials.eraseRemoved).pipe(
    Effect.retry(Schedule.spaced(ERASE_RETRY)),
    Effect.delay(ERASE_RETRY),
  );
  yield* FiberHandle.clear(eraser);
  yield* credentials.eraseRemoved.pipe(
    Effect.catchTag("CredentialsNotErased", (error) => {
      onError(error, { source: "mcp_credentials" });
      return FiberHandle.run(eraser, eraseLater);
    }),
  );
});

/** Keeps what the user chose for the tools that are still there. */
const removeOtherTools = (db: Database, serverId: string, tools: Array<{ name: string }>) =>
  db.delete(mcpTools).where(
    and(
      eq(mcpTools.serverId, serverId),
      notInArray(
        mcpTools.name,
        tools.map(({ name }) => name),
      ),
    ),
  );

type ToolRow = typeof mcpTools.$inferInsert;

/**
 * Marks each tool that is not what the server said before, whatever the order of its keys. A service
 * that Clanki knows can describe a tool that only reads in other words without that.
 */
const toToolRows = Effect.fnUntraced(function* (
  serverId: string,
  entry: McpCatalogEntry | null,
  tools: McpTool[],
) {
  const stored = yield* query((db) =>
    db.select().from(mcpTools).where(eq(mcpTools.serverId, serverId)),
  );
  const previous = new Map(stored.map((tool) => [tool.name, tool]));
  return tools.map(({ name, ...tool }): ToolRow => {
    const description = tool.description ?? null;
    const inputSchema = JSON.stringify(tool.inputSchema);
    const outputSchema = tool.outputSchema ? JSON.stringify(tool.outputSchema) : null;
    const readOnly = tool.annotations?.readOnlyHint === true;
    const isFree = readOnly && entry?.freeReads?.except.includes(name) === false;
    const before = previous.get(name);
    const hasChanged =
      before !== undefined &&
      !isFree &&
      ((before.readOnly === true && !readOnly) ||
        before.description !== description ||
        !isDeepStrictEqual(parseJsonRecord(before.inputSchema), parseJsonRecord(inputSchema)));
    return {
      serverId,
      name,
      description,
      inputSchema,
      outputSchema,
      readOnly,
      approval: isFree ? "allow" : "ask",
      changedSinceAllowed: hasChanged,
    };
  });
});

/** The database decides on the approval, because the user can have changed it since `toToolRows`. */
const saveTools = (db: Database, rows: ToolRow[]) =>
  rows.length === 0
    ? []
    : [
        db
          .insert(mcpTools)
          .values(rows)
          .onConflictDoUpdate({
            target: [mcpTools.serverId, mcpTools.name],
            set: {
              description: sql`excluded.description`,
              inputSchema: sql`excluded.input_schema`,
              readOnly: sql`excluded.read_only`,
              // A null is from before reads were free, when "ask" was no choice of the user.
              approval: sql`case
                when excluded.changed_since_allowed then 'ask'
                when ${mcpTools.readOnly} is null and not ${mcpTools.changedSinceAllowed}
                  and excluded.approval = 'allow' then 'allow'
                else ${mcpTools.approval}
              end`,
              changedSinceAllowed: sql`${mcpTools.changedSinceAllowed} or (excluded.changed_since_allowed and ${mcpTools.approval} = 'allow')`,
              outputSchema: sql`excluded.output_schema`,
            },
          }),
      ];

const createCredential = Effect.fnUntraced(function* (grant: Grant) {
  const { credentials } = yield* McpSettings;
  return credentials.create("mcp", yield* Effect.orDie(Schema.encodeEffect(grantSchema)(grant)));
});

export type SignInTarget = {
  /** Null for a server that is not connected yet. */
  id: string | null;
  userId: string;
  url: string;
  /** Null for a server whose address the user typed. */
  entry: McpCatalogEntry | null;
};

/** Adds the server, or gives the one with `id` its new access. */
export const saveSignedIn = Effect.fnUntraced(function* (
  { id, userId, url, entry }: SignInTarget,
  { name, tools }: ServerContent,
  grant: Grant | null,
) {
  const { changes } = yield* McpServers;
  const { credentials } = yield* McpSettings;
  const save = Effect.gen(function* () {
    const previous = id === null ? null : yield* requireStoredServer(id, userId);
    const serverId = previous?.id ?? crypto.randomUUID();
    const credential = grant && (yield* createCredential(grant));
    const rows = yield* toToolRows(serverId, previous ? findEntry(previous) : entry, tools);
    const state = {
      status: "connected",
      lastError: null,
      credentialId: credential?.id ?? null,
    } as const;
    yield* query(async (db) => {
      await db.batch([
        removeOtherTools(db, serverId, tools),
        ...(credential ? [credential.insert(db)] : []),
        previous
          ? db.update(mcpServers).set(state).where(eq(mcpServers.id, serverId))
          : db.insert(mcpServers).values({
              id: serverId,
              userId,
              url,
              name: entry?.name ?? name,
              catalogId: entry?.id,
              ...state,
            }),
        ...saveTools(db, rows),
        ...(previous?.credentialId ? credentials.remove(db, previous.credentialId) : []),
      ]);
      announce([topics.mcpServers]);
    });
    if (previous?.credentialId) {
      yield* eraseRemoved;
    }
    return serverId;
  });
  return yield* Effect.uninterruptible(Semaphore.withPermit(changes, save));
});

function describeOutcome(content: Result.Result<ServerContent, McpError>) {
  if (Result.isSuccess(content)) {
    return { status: "connected", lastError: null } as const;
  }
  const { failure } = content;
  return {
    status: failure instanceof McpSignInNeeded ? "expired" : "error",
    lastError: failure.message,
  } as const;
}

/** `content` is null when nothing is known about it, and then there can still be new tokens. */
const saveCheck = Effect.fnUntraced(function* (
  checked: StoredServer,
  content: Result.Result<ServerContent, McpError> | null,
  grant: Grant | null,
) {
  if (!content && !grant) {
    return;
  }
  const { changes } = yield* McpServers;
  const { credentials } = yield* McpSettings;
  const save = Effect.gen(function* () {
    const { id, credentialId } = checked;
    const current = yield* findServer(id);
    // Meanwhile, the user can have disconnected the server or signed in again.
    if (!current || current.credentialId !== credentialId) {
      return;
    }
    const credential = grant && (yield* createCredential(grant));
    const rows =
      content && Result.isSuccess(content)
        ? yield* toToolRows(id, findEntry(current), content.success.tools)
        : null;
    const outcome = content && describeOutcome(content);
    yield* query(async (db) => {
      await db.batch([
        db
          .update(mcpServers)
          .set(outcome ?? { status: current.status })
          .where(eq(mcpServers.id, id)),
        ...(rows ? [removeOtherTools(db, id, rows), ...saveTools(db, rows)] : []),
        ...(credential
          ? [
              credential.insert(db),
              db
                .update(mcpServers)
                .set({ credentialId: credential.id })
                .where(eq(mcpServers.id, id)),
              ...(credentialId ? credentials.remove(db, credentialId) : []),
            ]
          : []),
      ]);
      // New tokens after a call show nowhere.
      if (outcome) {
        announce([topics.mcpServers]);
      }
    });
    if (credential) {
      yield* eraseRemoved;
    }
  });
  yield* Semaphore.withPermit(changes, save);
});

/** The access, or the reason that there is none. */
const readGrant = Effect.fnUntraced(function* (credentialId: string) {
  const { credentials, onError } = yield* McpSettings;
  const refuse = (error: Error) => {
    onError(error, { source: "mcp_credentials" });
    return Effect.fail(new McpSignInNeeded("Clanki cannot read the saved access. Sign in again."));
  };
  const text = yield* credentials
    .read(credentialId)
    .pipe(Effect.catchTag("UnreadableCredentialError", refuse));
  return yield* Schema.decodeEffect(grantSchema)(text).pipe(
    // Its own error can hold what it refused.
    Effect.catchTag("SchemaError", () => refuse(new Error("The saved access is damaged"))),
  );
});

const takeTurn = <A, E, R>(serverId: string, work: Effect.Effect<A, E, R>) =>
  McpServers.use(({ turns }) => {
    const turn = turns.get(serverId) ?? Semaphore.makeUnsafe(1);
    turns.set(serverId, turn);
    return Semaphore.withPermit(turn, work);
  });

/** Saves new tokens whatever happens, because the previous ones may not work any more. */
const withServer = <A, E, R>(
  { id, userId }: Pick<StoredServer, "id" | "userId">,
  use: (url: string, access: Access) => Effect.Effect<A, E, R>,
  /** What this tells about the server, or null for nothing. */
  toContent: (
    result: Result.Result<A, E | McpSignInNeeded>,
  ) => Result.Result<ServerContent, McpError> | null,
) =>
  takeTurn(
    id,
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const { getRedirectUrl } = yield* McpSettings;
        // Only now, because the previous turn can have changed its tokens.
        const server = yield* requireStoredServer(id, userId);
        const grant = yield* Effect.result(
          server.credentialId ? readGrant(server.credentialId) : Effect.succeed(null),
        );
        if (Result.isFailure(grant)) {
          yield* saveCheck(server, Result.fail(grant.failure), null);
          return yield* Effect.fail(grant.failure);
        }
        const access = createAccess(getRedirectUrl(), "", grant.success);
        const result = yield* restore(use(server.url, access)).pipe(
          Effect.result,
          Effect.onInterrupt(() => saveCheck(server, null, access.getNewGrant())),
        );
        yield* saveCheck(server, toContent(result), access.getNewGrant());
        return yield* Effect.fromResult(result);
      }),
    ),
  );

/** Connects to every server, to learn whether the access still works and which tools there are. */
export const checkServers = Effect.fnUntraced(function* (userId: string) {
  const { checks } = yield* McpServers;
  const running: Array<Fiber.Fiber<unknown>> = [];
  for (const server of yield* listStoredServers(userId)) {
    // Not `onlyIfMissing`, which gives no fiber to wait for when there is one already.
    const other = yield* FiberMap.get(checks, server.id);
    running.push(
      Option.isSome(other)
        ? other.value
        : yield* FiberMap.run(
            checks,
            server.id,
            withServer(server, readServer, (content) => content).pipe(
              Effect.asVoid,
              // The server has the outcome, unless the user disconnected it meanwhile.
              Effect.catchTag(
                ["McpSignInNeeded", "McpUnavailable", "McpSignInFailed", "McpServerNotFound"],
                () => Effect.void,
              ),
            ),
          ),
    );
  }
  yield* Fiber.joinAll(running);
});

/**
 * After the update that brought `readOnly`, so that the user does not have to open the settings for it.
 * Saves no failure: without a connection, that would take all tools away until the next check.
 */
export const readMissingLabels = Effect.gen(function* () {
  const servers = yield* query((db) =>
    db
      .selectDistinct({ id: mcpServers.id, userId: mcpServers.userId })
      .from(mcpServers)
      .innerJoin(mcpTools, eq(mcpTools.serverId, mcpServers.id))
      .where(and(isNull(mcpTools.readOnly), eq(mcpServers.status, "connected"))),
  );
  yield* Effect.forEach(
    servers,
    (server) =>
      withServer(server, readServer, (content) =>
        Result.isSuccess(content) ? content : null,
      ).pipe(
        Effect.catchTag(
          ["McpSignInNeeded", "McpUnavailable", "McpSignInFailed", "McpServerNotFound"],
          () => Effect.void,
        ),
      ),
    { concurrency: "unbounded", discard: true },
  );
});

const requireTool = Effect.fnUntraced(function* (serverId: string, name: string) {
  const [tool] = yield* query((db) =>
    db
      .select({ inputSchema: mcpTools.inputSchema })
      .from(mcpTools)
      .where(and(eq(mcpTools.serverId, serverId), eq(mcpTools.name, name))),
  );
  return tool
    ? { name, inputSchema: parseJsonRecord(tool.inputSchema) }
    : yield* Effect.fail(new McpToolNotFound());
});

/** The owner must have approved the call, if the tool asks for that. */
export const callTool = Effect.fnUntraced(function* (
  server: Pick<StoredServer, "id" | "userId">,
  name: string,
  input: Record<string, unknown>,
) {
  const { calls } = yield* McpServers;
  const call = withServer(
    server,
    (url, access) =>
      Effect.flatMap(requireTool(server.id, name), (tool) =>
        callServerTool(url, access, tool, input),
      ),
    (result) =>
      Result.isFailure(result) && result.failure instanceof McpSignInNeeded
        ? Result.fail(result.failure)
        : null,
  );
  // Apart, because the gate cannot be interrupted, and then the time limits would not work.
  return yield* Fiber.join(yield* FiberSet.run(calls, call));
});

export const setToolApproval = Effect.fnUntraced(function* (
  id: string,
  userId: string,
  { names, approval }: McpToolApproval,
) {
  yield* requireStoredServer(id, userId);
  const changed = yield* query(async (db) => {
    const tools = await db
      .update(mcpTools)
      .set({ approval, changedSinceAllowed: false })
      .where(and(eq(mcpTools.serverId, id), inArray(mcpTools.name, names)))
      .returning({ name: mcpTools.name });
    if (tools.length > 0) {
      announce([topics.mcpServers]);
    }
    return tools;
  });
  if (changed.length === 0) {
    return yield* Effect.fail(new McpToolNotFound());
  }
  return yield* requireServer(id, userId);
});

export const renameServer = Effect.fnUntraced(function* (id: string, userId: string, name: string) {
  yield* requireStoredServer(id, userId);
  yield* query(async (db) => {
    await db.update(mcpServers).set({ name }).where(eq(mcpServers.id, id));
    announce([topics.mcpServers]);
  });
  return yield* requireServer(id, userId);
});

export const disconnectServer = Effect.fnUntraced(function* (id: string, userId: string) {
  const { changes } = yield* McpServers;
  const { credentials } = yield* McpSettings;
  const disconnect = Effect.gen(function* () {
    const { credentialId } = yield* requireStoredServer(id, userId);
    yield* query(async (db) => {
      await db.batch([
        db.delete(mcpServers).where(eq(mcpServers.id, id)),
        ...(credentialId ? credentials.remove(db, credentialId) : []),
      ]);
      announce([topics.mcpServers]);
    });
    if (credentialId) {
      yield* eraseRemoved;
    }
  });
  yield* Effect.uninterruptible(Semaphore.withPermit(changes, disconnect));
});
