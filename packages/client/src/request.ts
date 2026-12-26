import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  type ApiContract,
  buildPath,
  buildRequest,
  type EndpointTypes,
  type InputArgument,
  type Method,
  type PathParams,
} from "@clanki/contracts/api/contract";
import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { parseOrNull } from "@clanki/contracts/parse";

import { Cache, type ClientServices } from "./cache.ts";
import { Refused, SessionEnded, Unreachable, Unreadable } from "./errors.ts";
import { type Connection, Platform, type SessionEnd } from "./platform.ts";
import { SavedAnswers } from "./saved.ts";
import { Session } from "./session.ts";

type Options = Omit<RequestInit, "headers" | "signal"> & { headers?: Record<string, string> };

function connect(connection: Connection, path: string, options: Options): [string, RequestInit] {
  if (connection.type === "cookie") {
    return [path, { ...options, credentials: "include" }];
  }
  const { origin, token } = connection;
  return [
    `${origin}${path}`,
    {
      ...options,
      // Keeps the token with this server, and iOS from storing cookies of it.
      redirect: "error",
      credentials: "omit",
      headers: {
        ...options.headers,
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    },
  ];
}

/** Interruption aborts the signal. Whatever else goes wrong means that the server did not answer. */
const reach = <A>(ask: (signal: AbortSignal) => PromiseLike<A>) =>
  Effect.flatMap(Platform, ({ unreachable }) =>
    Effect.tryPromise({
      try: ask,
      catch: (cause) => new Unreachable({ message: unreachable, cause }),
    }),
  );

/** For what takes the server longer than other answers. Only counts in an app that has a limit. */
const LongerTimeout = Context.Reference<Duration.Input | null>("@clanki/client/LongerTimeout", {
  defaultValue: () => null,
});

export const allowTime = (duration: Duration.Input) =>
  Effect.provideService(LongerTimeout, duration);

/** Takes a server that is silent for this long for gone. */
const waitFor = (duration: Duration.Input) =>
  Effect.timeoutOrElse({
    duration,
    orElse: () =>
      Effect.flatMap(Platform, ({ unreachable }) =>
        Effect.fail(new Unreachable({ message: unreachable })),
      ),
  });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toRefusal(text: string): Refused | Unreadable {
  const failure = parseOrNull(apiFailureSchema, parseJson(text));
  return failure ? new Refused(failure.error) : new Unreadable();
}

/** Stops everything that needs the session, and forgets what it loaded. */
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

/** For opening a session: there, `unauthorized` is about the link. Use `request()` for the rest. */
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
    const { path, init } = buildRequest(contract, method, ...input);
    const [url, options] = connect(connection, path, init);
    const answer = reach(async (signal) => {
      const response = await fetch(url, { ...options, signal });
      return { ok: response.ok, text: await response.text() };
    });
    const { timeout } = yield* Platform;
    const longer = yield* LongerTimeout;
    const { ok, text } = yield* timeout === null ? answer : waitFor(longer ?? timeout)(answer);
    if (!ok) {
      return yield* Effect.fail(toRefusal(text));
    }
    const { [method]: endpoint } = contract.endpoints;
    // Such as 204, when there is nothing to tell.
    const body = text === "" ? { data: undefined } : parseJson(text);
    const { data } = yield* Schema.decodeUnknownEffect(apiSuccessSchema(endpoint.data))(body).pipe(
      Effect.mapError(() => new Unreadable()),
    );
    return data;
  });

/** Calls an endpoint through its contract, and checks the answer against it. */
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

/** The server sends something every 20 seconds, so a longer silence means that it is gone. */
const SILENCE = "45 seconds";

/**
 * Gives every event of a stream to `onEvent`, until the server ends it. Reads the answer itself, since
 * a phone has no `EventSource`, which also does not tell why the server refused.
 */
export const requestEvents = <Path extends string, Event>(
  contract: { readonly path: Path },
  params: PathParams<Path>,
  schema: Schema.Decoder<Event>,
  onEvent: (event: Event) => void,
) =>
  Effect.gen(function* () {
    const platform = yield* Platform;
    const [url, options] = connect(
      yield* platform.connection,
      buildPath(contract.path, params),
      {},
    );

    const gone = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );
    const response = yield* reach(() => fetch(url, { ...options, signal: gone.signal })).pipe(
      waitFor(platform.timeout ?? SILENCE),
    );
    if (!response.ok || !response.body) {
      return yield* Effect.fail(toRefusal(yield* reach(() => response.text())));
    }

    const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = yield* waitFor(SILENCE)(reach(() => reader.read()));
      if (done) {
        return;
      }
      const blocks = (text + decoder.decode(value, { stream: true })).split("\n\n");
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        // The other ones only show that the server is there.
        if (block.startsWith("data: ")) {
          const event = parseOrNull(schema, parseJson(block.slice("data: ".length)));
          if (event === null) {
            return yield* Effect.fail(new Unreadable());
          }
          onEvent(event);
        }
      }
    }
  }).pipe(Effect.scoped, Effect.catchTag("Refused", noticeEnd));
