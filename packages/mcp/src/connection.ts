import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { jsonRecordSchema, parseOrNull } from "@clanki/contracts/parse";

import type { Access } from "./access.ts";
import { type McpError, McpUnavailable, toMcpError } from "./errors.ts";

const CONNECT_TIME = "20 seconds";
const LIST_TIME = "20 seconds";
const SIGN_IN_TIME = "20 seconds";
const CLOSE_TIME = "3 seconds";
const MAX_NAME_LENGTH = 100;

const serverInfoSchema = Schema.Struct({
  name: Schema.String,
  title: Schema.optional(Schema.String),
});
const toolsPageSchema = Schema.Struct({
  tools: Schema.Array(
    Schema.Struct({
      name: Schema.String.check(Schema.isMinLength(1)),
      description: Schema.optional(Schema.String),
      inputSchema: jsonRecordSchema,
    }),
  ),
  nextCursor: Schema.optional(Schema.String),
});

export type McpTool = (typeof toolsPageSchema.Type)["tools"][number];
export type ServerContent = { name: string; tools: McpTool[] };

/** Every request of the SDK goes through this, so that ending the scope ends them all. */
const openWeb = Effect.map(
  Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  ),
  ({ signal }) => {
    const state = { wantsSignIn: false };
    const fetchUntilClosed: FetchLike = async (url, init) => {
      const signals = init?.signal ? [signal, init.signal] : [signal];
      const response = await fetch(url, { ...init, signal: AbortSignal.any(signals) }).catch(() => {
        throw new McpUnavailable("Clanki could not reach the server. Check the address.");
      });
      state.wantsSignIn ||= response.status === 401;
      return response;
    };
    const ask = <A>(work: () => Promise<A>, duration: Duration.Input): Effect.Effect<A, McpError> =>
      Effect.tryPromise({
        try: work,
        catch: (error) => toMcpError(error, state.wantsSignIn),
      }).pipe(withLimit(duration));
    return { fetch: fetchUntilClosed, ask };
  },
);

const withLimit = (duration: Duration.Input) =>
  Effect.timeoutOrElse({
    duration,
    orElse: () => Effect.fail(new McpUnavailable("The server took too long to answer.")),
  });

const listTools = Effect.fnUntraced(function* (
  client: Client,
  { ask }: Effect.Success<typeof openWeb>,
) {
  const tools = new Map<string, McpTool>();
  let cursor: string | undefined;
  do {
    const params = cursor === undefined ? {} : { cursor };
    // Not `client.listTools()`, which also compiles the schemas that the server sends.
    const result = yield* ask(
      () => client.request({ method: "tools/list", params }, ResultSchema),
      LIST_TIME,
    );
    const page =
      parseOrNull(toolsPageSchema, result) ??
      (yield* Effect.fail(
        new McpUnavailable("The server sent a list of tools that Clanki cannot read."),
      ));
    for (const tool of page.tools) {
      tools.set(tool.name, tool);
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return [...tools.values()];
});

/** Fails with `McpSignInNeeded` when `access` does not suffice, and then has the page to sign in. */
export const readServer = Effect.fnUntraced(function* (url: string, access: Access) {
  const web = yield* openWeb;
  const { client, transport } = yield* Effect.acquireRelease(
    Effect.sync(() => ({
      client: new Client({ name: "Clanki", version: "1.0.0" }),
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
  // @ts-expect-error -- the SDK is not compiled with `exactOptionalPropertyTypes`
  yield* web.ask(() => client.connect(transport), CONNECT_TIME);

  const info = parseOrNull(serverInfoSchema, client.getServerVersion());
  const names = [info?.title, info?.name].map((name) => name?.trim().slice(0, MAX_NAME_LENGTH));
  const tools = client.getServerCapabilities()?.tools
    ? yield* listTools(client, web).pipe(withLimit(LIST_TIME))
    : [];
  const content: ServerContent = { name: names.find(Boolean) ?? new URL(url).host, tools };
  return content;
}, Effect.scoped);

/** Trades the code that the browser brought back for tokens, which `access` then has. */
export const exchangeCode = Effect.fnUntraced(function* (
  url: string,
  access: Access,
  authorizationCode: string,
) {
  const web = yield* openWeb;
  yield* web.ask(
    () => auth(access.provider, { serverUrl: url, authorizationCode, fetchFn: web.fetch }),
    SIGN_IN_TIME,
  );
}, Effect.scoped);
