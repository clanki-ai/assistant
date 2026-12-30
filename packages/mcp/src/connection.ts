import {
  auth,
  Client,
  type FetchLike,
  ProtocolError,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";
import { jsonRecordSchema, parseOrNull } from "@clanki/contracts/parse";

import type { Access } from "./access.ts";
import {
  McpCallUnanswered,
  type McpError,
  McpSignInNeeded,
  McpToolFailed,
  McpUnavailable,
  toMcpError,
} from "./errors.ts";

const CONNECT_TIME = "20 seconds";
const LIST_TIME = "20 seconds";
const CALL_TIME = "1 minute";
export const SIGN_IN_TIME = "20 seconds";
const CLOSE_TIME = "3 seconds";
const MAX_NAME_LENGTH = 100;

const serverInfoSchema = Schema.Struct({
  name: Schema.String,
  title: Schema.optional(Schema.String),
});
/** Clanki reads the results itself, so the SDK only has to pass them on. */
const resultSchema = Schema.toStandardSchemaV1(jsonRecordSchema);
const toolsPageSchema = Schema.Struct({
  tools: Schema.Array(
    Schema.Struct({
      name: Schema.String.check(Schema.isMinLength(1)),
      description: Schema.optional(Schema.String),
      inputSchema: jsonRecordSchema,
      outputSchema: Schema.optional(Schema.NullOr(jsonRecordSchema)),
      annotations: Schema.optional(jsonRecordSchema),
    }),
  ),
  nextCursor: Schema.optional(Schema.String),
});

const toolResultSchema = Schema.Struct({
  content: Schema.optional(
    Schema.Array(
      Schema.Struct({
        type: Schema.String,
        text: Schema.optional(Schema.String),
        resource: Schema.optional(Schema.Struct({ text: Schema.optional(Schema.String) })),
      }),
    ),
  ),
  structuredContent: Schema.optional(jsonRecordSchema),
  isError: Schema.optional(Schema.Boolean),
});

export type McpTool = (typeof toolsPageSchema.Type)["tools"][number];
export type ServerContent = { name: string; tools: McpTool[] };

/** Every request of the SDK goes through this, so that ending the scope ends them all. */
export const openWeb = Effect.fnUntraced(function* (server: string) {
  const { signal } = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );
  // The user cannot correct the address of a service that Clanki knows.
  const isTyped = !mcpCatalog.some(({ url }) => url === server);
  const state = { wantsSignIn: false };
  const fetchUntilClosed: FetchLike = async (url, init) => {
    const signals = init?.signal ? [signal, init.signal] : [signal];
    const response = await fetch(url, { ...init, signal: AbortSignal.any(signals) }).catch(() => {
      throw new McpUnavailable(
        isTyped
          ? "Clanki could not reach the MCP server. Check the address."
          : "Clanki could not reach the service. Try again later.",
      );
    });
    state.wantsSignIn ||= response.status === 401;
    return response;
  };
  const ask = <A>(work: () => Promise<A>, duration: Duration.Input): Effect.Effect<A, McpError> =>
    Effect.tryPromise({
      try: work,
      catch: (error) => toMcpError(error, { wantsSignIn: state.wantsSignIn, isTyped }),
    }).pipe(withLimit(duration));
  return { fetch: fetchUntilClosed, ask };
});

const withLimit = (duration: Duration.Input) =>
  Effect.timeoutOrElse({
    duration,
    orElse: () => Effect.fail(new McpUnavailable("The service took too long to answer.")),
  });

const listTools = Effect.fnUntraced(function* (
  client: Client,
  { ask }: Effect.Success<ReturnType<typeof openWeb>>,
) {
  const tools = new Map<string, McpTool>();
  let cursor: string | undefined;
  do {
    const params = cursor === undefined ? {} : { cursor };
    // Not `client.listTools()`, which also compiles the schemas that the server sends.
    const result = yield* ask(
      () => client.request({ method: "tools/list", params }, resultSchema),
      LIST_TIME,
    );
    const page =
      parseOrNull(toolsPageSchema, result) ??
      (yield* Effect.fail(
        new McpUnavailable("Clanki cannot read what the service says it can do."),
      ));
    for (const tool of page.tools) {
      tools.set(tool.name, tool);
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return [...tools.values()];
});

/** Fails with `McpSignInNeeded` when `access` does not suffice, and then has the page to sign in. */
const connect = Effect.fnUntraced(function* (url: string, access: Access) {
  const web = yield* openWeb(url);
  const { client, transport } = yield* Effect.acquireRelease(
    Effect.sync(() => ({
      client: new Client(
        { name: "Clanki", version: "1.0.0" },
        // Some servers speak only the version of 2026-07-28, and others only those before it.
        { versionNegotiation: { mode: "auto" }, logger: {} },
      ),
      transport: new StreamableHTTPClientTransport(new URL(url), {
        authProvider: access.provider,
        fetch: web.fetch,
      }),
    })),
    (opened, exit) =>
      Effect.promise(async () => {
        // Whatever a server answers to a goodbye, there is nothing left to do.
        if (Exit.isSuccess(exit)) {
          await opened.transport.terminateSession().catch(() => null);
        }
        await opened.client.close().catch(() => null);
      }).pipe(Effect.timeoutOption(CLOSE_TIME)),
  );
  yield* web.ask(() => client.connect(transport), CONNECT_TIME);
  return { client, web };
});

export const readServer = Effect.fnUntraced(function* (url: string, access: Access) {
  const { client, web } = yield* connect(url, access);
  const info = parseOrNull(serverInfoSchema, client.getServerVersion());
  const names = [info?.title, info?.name].map((name) => name?.trim().slice(0, MAX_NAME_LENGTH));
  const tools = client.getServerCapabilities()?.tools
    ? yield* listTools(client, web).pipe(withLimit(LIST_TIME))
    : [];
  const content: ServerContent = { name: names.find(Boolean) ?? new URL(url).host, tools };
  return content;
}, Effect.scoped);

/** `structured` is for programs, and most servers leave it out. */
export type ToolAnswer = { text: string; structured: Record<string, unknown> | null };

function readToolResult(result: unknown): Effect.Effect<ToolAnswer, McpToolFailed> {
  const parsed = parseOrNull(toolResultSchema, result);
  if (!parsed) {
    return Effect.fail(new McpToolFailed("The service sent a result that Clanki cannot read."));
  }
  const { content = [], structuredContent, isError } = parsed;
  const texts = content.flatMap(({ text, resource }) => text ?? resource?.text ?? []);
  const leftOut = content.filter(({ text, resource }) => (text ?? resource?.text) === undefined);
  if (texts.length === 0 && structuredContent) {
    texts.push(JSON.stringify(structuredContent));
  }
  if (leftOut.length > 0) {
    // First, because the end of a long result is cut off.
    texts.unshift(
      `[Left out, because it is not text: ${leftOut.map(({ type }) => type).join(", ")}.]`,
    );
  }
  const text = texts.join("\n\n");
  return isError
    ? Effect.fail(new McpToolFailed(text || "This failed, and the service did not say why."))
    : Effect.succeed({
        text: text || "The tool gave no result.",
        structured: structuredContent ?? null,
      });
}

export const callServerTool = Effect.fnUntraced(function* (
  url: string,
  access: Access,
  { name, inputSchema }: Pick<McpTool, "name" | "inputSchema">,
  input: Record<string, unknown>,
) {
  const { client, web } = yield* connect(url, access);
  const options = {
    // Its own limit must not come before ours.
    timeout: 2 * Duration.toMillis(CALL_TIME),
    // Tells which inputs the server also wants as headers. Without the schema of the output, which
    // the SDK would compile.
    toolDefinition: { name, inputSchema: { ...inputSchema, type: "object" as const } },
  };
  const answer = yield* web
    .ask(
      () =>
        client.callTool({ name, arguments: input }, options).then(
          (result) => ({ result }),
          (error: unknown) => {
            if (error instanceof ProtocolError) {
              return { refusal: error.message };
            }
            throw error;
          },
        ),
      CALL_TIME,
    )
    .pipe(
      Effect.mapError((error) =>
        error instanceof McpSignInNeeded ? error : new McpCallUnanswered(),
      ),
    );
  return yield* "refusal" in answer
    ? Effect.fail(new McpToolFailed(answer.refusal))
    : readToolResult(answer.result);
}, Effect.scoped);

/** Trades the code that the browser brought back for tokens, which `access` then has. */
export const exchangeCode = Effect.fnUntraced(function* (
  url: string,
  access: Access,
  authorizationCode: string,
  iss: string | undefined,
) {
  const web = yield* openWeb(url);
  const answer = { authorizationCode, ...(iss === undefined ? {} : { iss }) };
  yield* web.ask(
    () => auth(access.provider, { serverUrl: url, ...answer, fetchFn: web.fetch }),
    SIGN_IN_TIME,
  );
}, Effect.scoped);
