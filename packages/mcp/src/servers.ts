import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { Database } from "@clanki/db";
import { mcpServers, mcpTools } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { createAccess, type Grant, grantSchema } from "./access.ts";
import { type McpTool, readServer, type ServerContent } from "./connection.ts";
import { type McpError, McpServerNotFound, McpSignInNeeded } from "./errors.ts";
import { McpSettings } from "./settings.ts";

const ERASE_RETRY = "30 seconds";

export class McpServers extends Context.Service<
  McpServers,
  {
    /** For the steps of one change. Nothing waits for a server while it holds this. */
    readonly changes: Semaphore.Semaphore;
    /** One for each server, because many give a refresh token that works only once. */
    readonly checks: FiberMap.FiberMap<string, unknown, never>;
    readonly eraser: FiberHandle.FiberHandle;
  }
>()("@clanki/mcp/McpServers") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      changes: Semaphore.make(1),
      checks: FiberMap.make<string, unknown, never>(),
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

const listStoredServers = (userId: string) =>
  query((db) =>
    db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.userId, userId))
      .orderBy(asc(mcpServers.createdAt), asc(mcpServers.id)),
  );

/** Without the address, whose query can hold a key. */
export const listServers = Effect.fnUntraced(function* (userId: string) {
  const servers = yield* listStoredServers(userId);
  const tools = yield* query((db) =>
    db
      .select({
        serverId: mcpTools.serverId,
        name: mcpTools.name,
        description: mcpTools.description,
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
    catalogId,
    status,
    lastError,
    tools: tools
      .filter(({ serverId }) => serverId === id)
      .map((tool) => ({ name: tool.name, description: tool.description })),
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
const removeOtherTools = (db: Database, serverId: string, tools: McpTool[]) =>
  db.delete(mcpTools).where(
    and(
      eq(mcpTools.serverId, serverId),
      notInArray(
        mcpTools.name,
        tools.map(({ name }) => name),
      ),
    ),
  );

const saveTools = (db: Database, serverId: string, tools: McpTool[]) =>
  tools.length === 0
    ? []
    : [
        db
          .insert(mcpTools)
          .values(
            tools.map(({ name, description, inputSchema }) => ({
              serverId,
              name,
              description: description ?? null,
              inputSchema: JSON.stringify(inputSchema),
            })),
          )
          .onConflictDoUpdate({
            target: [mcpTools.serverId, mcpTools.name],
            set: {
              description: sql`excluded.description`,
              inputSchema: sql`excluded.input_schema`,
            },
          }),
      ];

const createCredential = Effect.fnUntraced(function* (grant: Grant) {
  const { credentials } = yield* McpSettings;
  return credentials.create("mcp", yield* Effect.orDie(Schema.encodeEffect(grantSchema)(grant)));
});

/** Adds the server, or gives the one with `id` its new access. */
export const saveSignedIn = Effect.fnUntraced(function* (
  { id, userId, url }: { id: string | null; userId: string; url: string },
  { name, tools }: ServerContent,
  grant: Grant | null,
) {
  const { changes } = yield* McpServers;
  const { credentials } = yield* McpSettings;
  const save = Effect.gen(function* () {
    const previous = id === null ? null : yield* requireStoredServer(id, userId);
    const serverId = previous?.id ?? crypto.randomUUID();
    const credential = grant && (yield* createCredential(grant));
    const state = {
      status: "connected",
      lastError: null,
      credentialId: credential?.id ?? null,
    } as const;
    yield* query((db) =>
      db.batch([
        removeOtherTools(db, serverId, tools),
        ...(credential ? [credential.insert(db)] : []),
        previous
          ? db.update(mcpServers).set(state).where(eq(mcpServers.id, serverId))
          : db.insert(mcpServers).values({ id: serverId, userId, url, name, ...state }),
        ...saveTools(db, serverId, tools),
        ...(previous?.credentialId ? credentials.remove(db, previous.credentialId) : []),
      ]),
    );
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

/** `content` is null when the check was interrupted, which can be after it got new tokens. */
const saveCheck = Effect.fnUntraced(function* (
  checked: StoredServer,
  content: Result.Result<ServerContent, McpError> | null,
  grant: Grant | null,
) {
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
    const tools = content && Result.isSuccess(content) ? content.success.tools : null;
    const outcome = content && describeOutcome(content);
    yield* query((db) =>
      db.batch([
        db
          .update(mcpServers)
          .set(outcome ?? { status: current.status })
          .where(eq(mcpServers.id, id)),
        ...(tools ? [removeOtherTools(db, id, tools), ...saveTools(db, id, tools)] : []),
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
      ]),
    );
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

/** Saves new tokens whatever happens, because the previous ones may not work any more. */
const checkServer = (server: StoredServer) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const { getRedirectUrl } = yield* McpSettings;
      const grant = yield* Effect.result(
        server.credentialId ? readGrant(server.credentialId) : Effect.succeed(null),
      );
      if (Result.isFailure(grant)) {
        yield* saveCheck(server, Result.fail(grant.failure), null);
        return;
      }
      const access = createAccess(getRedirectUrl(), "", grant.success);
      const content = yield* restore(readServer(server.url, access)).pipe(
        Effect.result,
        Effect.onInterrupt(() => saveCheck(server, null, access.getNewGrant())),
      );
      yield* saveCheck(server, content, access.getNewGrant());
    }),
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
        : yield* FiberMap.run(checks, server.id, checkServer(server)),
    );
  }
  yield* Fiber.joinAll(running);
});

export const renameServer = Effect.fnUntraced(function* (id: string, userId: string, name: string) {
  yield* requireStoredServer(id, userId);
  yield* query((db) => db.update(mcpServers).set({ name }).where(eq(mcpServers.id, id)));
  return yield* requireServer(id, userId);
});

export const disconnectServer = Effect.fnUntraced(function* (id: string, userId: string) {
  const { changes } = yield* McpServers;
  const { credentials } = yield* McpSettings;
  const disconnect = Effect.gen(function* () {
    const { credentialId } = yield* requireStoredServer(id, userId);
    yield* query((db) =>
      db.batch([
        db.delete(mcpServers).where(eq(mcpServers.id, id)),
        ...(credentialId ? credentials.remove(db, credentialId) : []),
      ]),
    );
    if (credentialId) {
      yield* eraseRemoved;
    }
  });
  yield* Effect.uninterruptible(Semaphore.withPermit(changes, disconnect));
});
