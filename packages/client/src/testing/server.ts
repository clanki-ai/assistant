import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";

import { Cache, type Query } from "../cache.ts";
import { type Connection, Platform, type SessionEnd } from "../platform.ts";
import { makeServices } from "../services.ts";

type Answer = (init: RequestInit) => Response | Promise<Response>;

/** Takes the place of the server: `answers` has one for each method and path. */
export function fakeServer() {
  const answers = new Map<string, Answer>();
  const requests: string[] = [];
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url, init) => {
    const name = `${init.method ?? "GET"} ${url}`;
    requests.push(name);
    const answer = answers.get(name);
    if (!answer) {
      throw new TypeError("Failed to fetch");
    }
    return answer(init);
  });
  vi.stubGlobal("fetch", fetch);
  return {
    fetch,
    requests,
    /** Without an answer, the server cannot be reached. */
    answer: (name: string, answer: Answer | null) =>
      answer ? answers.set(name, answer) : answers.delete(name),
  };
}

export const data = (value: unknown) => () => Response.json({ data: value });
export const refusal = (code: string, status: number) => () =>
  Response.json({ error: { code, message: "The server says why" } }, { status });

/** An answer that comes when the test gives it. */
export function lateAnswer() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  return { answer: () => promise, resolve };
}

/** An answer with server-sent events, which stays open until the test or the client ends it. */
export function eventStream() {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const state = { isAborted: false };
  return {
    state,
    answer: (init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start: (started) => {
          controller = started;
        },
      });
      init.signal?.addEventListener("abort", () => {
        state.isAborted = true;
      });
      return new Response(body);
    },
    sendText: (text: string) => controller?.enqueue(encoder.encode(text)),
    send: (event: unknown) =>
      controller?.enqueue(encoder.encode(`:\n\ndata: ${JSON.stringify(event)}\n\n`)),
    end: () => controller?.close(),
  };
}

export const forget = vi.fn<(reason: SessionEnd) => void>();
export const reportError = vi.fn<(error: unknown) => void>();

export const servicesFor = (connection: Connection) =>
  makeServices(
    Layer.succeed(Platform, {
      connection: Effect.succeed(connection),
      keep: () => Effect.void,
      forget: (reason) => Effect.sync(() => forget(reason)),
      timeout: connection.type === "token" ? "10 seconds" : null,
      unreachable: "Is Clanki running?",
      reportError,
    }),
  );

/** With the services of a browser. */
export const services = servicesFor({ type: "cookie" });

/** Lets the promises of requests finish. The clock of a test only moves by hand. */
export const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
});

/** Shows a query, as a screen does. */
export const open = <A>(query: Query<A>) =>
  Effect.gen(function* () {
    const entry = query.find(yield* Cache);
    const close = entry.subscribe(() => undefined);
    yield* settle;
    return { read: entry.getState, close };
  });
