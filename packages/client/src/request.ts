import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Base64 from "effect/encoding/Base64";

import {
  type ApiContract,
  buildPath,
  buildRequest,
  type EndpointTypes,
  type InputArgument,
  type Method,
  type PathParams,
} from "@clanki/contracts/api/contract";
import type { Answer } from "@clanki/connect/app";
import {
  API_VERSION,
  API_VERSION_HEADER,
  apiFailureSchema,
  apiSuccessSchema,
} from "@clanki/contracts/api/schemas";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

import { AskedTopics, Cache, NotedChange, type ClientServices } from "./cache.ts";
import { OtherVersion, Refused, SessionEnded, Unreachable, Unreadable } from "./errors.ts";
import { type Connection, Platform, type SessionEnd } from "./platform.ts";
import { SavedAnswers } from "./saved.ts";
import { Session } from "./session.ts";

type Options = Pick<RequestInit, "method" | "keepalive"> & {
  headers?: Record<string, string>;
  body?: string;
};
type Send = (signal: AbortSignal) => Promise<Answer>;

const prepare = Effect.fnUntraced(function* (
  connection: Connection,
  path: string,
  options: Options,
) {
  if (connection.type === "cookie") {
    const send: Send = (signal) => fetch(path, { ...options, credentials: "include", signal });
    return send;
  }
  const { token } = connection;
  const withToken = {
    ...options,
    headers: {
      ...options.headers,
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    },
  };
  if (connection.type === "relay") {
    const { relay } = yield* Platform;
    if (!relay) {
      return yield* Effect.die(new Error("This app has no connections through a relay"));
    }
    const request = yield* relay.tunnelTo(connection);
    const send: Send = (signal) => request(path, { ...withToken, signal });
    return send;
  }
  const send: Send = (signal) =>
    fetch(`${connection.origin}${path}`, {
      ...withToken,
      // Keeps the token with this server, and iOS from storing cookies of it.
      redirect: "error",
      credentials: "omit",
      signal,
    });
  return send;
});

/** Whatever goes wrong here means that the server did not answer, unless the relay knows better. */
const reach = <A>(connection: Connection, call: (signal: AbortSignal) => PromiseLike<A>) =>
  Effect.flatMap(Platform, ({ unreachable }) =>
    Effect.tryPromise({
      try: call,
      catch: (cause) =>
        cause instanceof Refused || cause instanceof OtherVersion
          ? cause
          : new Unreachable({ message: unreachable(connection), cause }),
    }),
  ).pipe(
    Effect.tapErrorTag("OtherVersion", ({ older }) =>
      Effect.map(Session, ({ setOlderSide }) => setOlderSide(older)),
    ),
  );

/** Does not fail: what the server did is done, and the app shows what to update instead. */
const compareVersion = Effect.fnUntraced(function* ({
  ok,
  headers,
}: Pick<Answer, "ok" | "headers">) {
  const version = headers.get(API_VERSION_HEADER);
  // A proxy can refuse a request too, and a server from before the header gives good answers without.
  if (version === null && !ok) {
    return;
  }
  const difference = Number(version) - API_VERSION;
  const { setOlderSide } = yield* Session;
  setOlderSide(difference === 0 ? null : difference < 0 ? "server" : "app");
});

const LongerTimeout = Context.Reference<Duration.Input | null>("@clanki/client/LongerTimeout", {
  defaultValue: () => null,
});

export const allowTime = (duration: Duration.Input) =>
  Effect.provideService(LongerTimeout, duration);

const waitFor = (connection: Connection, duration: Duration.Input) =>
  Effect.timeoutOrElse({
    duration,
    orElse: () =>
      Effect.flatMap(Platform, ({ unreachable }) =>
        Effect.fail(new Unreachable({ message: unreachable(connection) })),
      ),
  });

const toRefusal = Effect.fnUntraced(function* (
  connection: Connection,
  status: number,
  text: string,
) {
  const failure = parseOrNull(apiFailureSchema, parseJsonRecord(text));
  if (failure) {
    return new Refused(failure.error);
  }
  // A proxy says it in its own words when it cannot reach Clanki. For portless that can be a 404.
  if (status === 404 || status >= 500) {
    const { unreachable } = yield* Platform;
    return new Unreachable({ message: unreachable(connection) });
  }
  return new Unreadable();
});

export const endSession = Effect.fnUntraced(function* (reason: SessionEnd) {
  const { forget } = yield* Platform;
  const { clear } = yield* SavedAnswers;
  const session = yield* Session;
  const cache = yield* Cache;
  yield* forget(reason);
  yield* clear;
  session.setEnded(true);
  cache.clear();
  // It can be a request of the cache that found out, which `cache.clear()` then interrupts.
}, Effect.uninterruptible);

const noticeEnd = (error: Refused): Effect.Effect<never, Refused | SessionEnded, ClientServices> =>
  error.code === "unauthorized"
    ? Effect.andThen(endSession("refused"), Effect.fail(new SessionEnded()))
    : Effect.fail(error);

/** Gives what `read` makes of a good answer, and fails with what the server says otherwise. */
const ask = Effect.fnUntraced(function* <A>(
  connection: Connection,
  path: string,
  options: Options,
  read: (answer: Answer) => Promise<A>,
) {
  const { timeout } = yield* Platform;
  const longer = yield* LongerTimeout;
  const asking = Effect.flatMap(prepare(connection, path, options), (send) =>
    reach(connection, async (signal) => {
      const answer = await send(signal);
      const { ok, status, headers } = answer;
      return ok
        ? { ok, headers, result: await read(answer) }
        : { ok, headers, status, text: await answer.text() };
    }),
  );
  const outcome = yield* timeout === null ? asking : waitFor(connection, longer ?? timeout)(asking);
  yield* compareVersion(outcome);
  return outcome.ok
    ? outcome.result
    : yield* Effect.fail(yield* toRefusal(connection, outcome.status, outcome.text));
});

/** For opening a session: there, `unauthorized` is about the link. */
export const requestAt = <
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(
  connection: Connection,
  contract: ApiContract<Path, Types>,
  method: M,
  ...input: InputArgument<Path, Types[M]>
) =>
  Effect.gen(function* () {
    const { path, init, topics } = buildRequest(contract, method, ...input);
    const noteTopics = yield* AskedTopics;
    noteTopics(topics);
    const text = yield* ask(connection, path, init, async (answer) => answer.text());
    const { [method]: endpoint } = contract.endpoints;
    const body = text === "" ? { data: undefined } : parseJsonRecord(text);
    const { data, change } = yield* Schema.decodeUnknownEffect(apiSuccessSchema(endpoint.data))(
      body,
    ).pipe(Effect.mapError(() => new Unreadable()));
    const noteChange = yield* NotedChange;
    noteChange(change ?? 0);
    return data;
  });

export const request = <
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(
  contract: ApiContract<Path, Types>,
  method: M,
  ...input: InputArgument<Path, Types[M]>
) =>
  Effect.gen(function* () {
    const { connection } = yield* Platform;
    return yield* requestAt(yield* connection, contract, method, ...input);
  }).pipe(Effect.catchTag("Refused", noticeEnd));

async function readBytes(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
    length += value.length;
  }
  const bytes = new Uint8Array(length);
  let start = 0;
  for (const part of parts) {
    bytes.set(part, start);
    start += part.length;
  }
  return bytes;
}

/** A file, as an address that an image can show. The phone itself cannot load one through a relay. */
export const requestDataUrl = <Path extends string>(
  contract: { readonly path: Path },
  params: PathParams<Path>,
) =>
  Effect.gen(function* () {
    const { connection } = yield* Platform;
    const path = buildPath(contract.path, params);
    return yield* ask(yield* connection, path, {}, async ({ headers, body }) => {
      const bytes = body ? await readBytes(body) : new Uint8Array();
      return `data:${headers.get("content-type")};base64,${Base64.encode(bytes)}`;
    });
  }).pipe(Effect.catchTag("Refused", noticeEnd));

/** The server sends something every 20 seconds, so a longer silence means that it is gone. */
const SILENCE = "45 seconds";

/** A phone has no `EventSource`, which also does not tell why the server refused. */
export const requestEvents = <Path extends string, Event>(
  contract: { readonly path: Path },
  params: PathParams<Path>,
  schema: Schema.Decoder<Event>,
  onEvent: (event: Event) => void,
) =>
  Effect.gen(function* () {
    const platform = yield* Platform;
    const connection = yield* platform.connection;

    const gone = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );
    const response = yield* prepare(connection, buildPath(contract.path, params), {}).pipe(
      Effect.flatMap((send) => reach(connection, () => send(gone.signal))),
      waitFor(connection, platform.timeout ?? SILENCE),
    );
    yield* compareVersion(response);
    if (!response.ok || !response.body) {
      const text = yield* reach(connection, () => response.text());
      return yield* Effect.fail(yield* toRefusal(connection, response.status, text));
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = yield* waitFor(
        connection,
        SILENCE,
      )(reach(connection, () => reader.read()));
      if (done) {
        return;
      }
      const blocks = (text + decoder.decode(value, { stream: true })).split("\n\n");
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        // The other ones only show that the server is there.
        if (block.startsWith("data: ")) {
          const event = parseOrNull(schema, parseJsonRecord(block.slice("data: ".length)));
          if (event === null) {
            return yield* Effect.fail(new Unreadable());
          }
          onEvent(event);
        }
      }
    }
  }).pipe(Effect.scoped, Effect.catchTag("Refused", noticeEnd));
