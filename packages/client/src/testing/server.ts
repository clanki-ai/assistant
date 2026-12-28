import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";

import { createKeyPair, formatPublicKey } from "@clanki/connect/keys";
import { serveTunnel } from "@clanki/connect/server";
import { PING, PONG } from "@clanki/contracts/connect/relay";

import { Cache, type Query } from "../cache.ts";
import { type Connection, Platform, type Relay, type SessionEnd } from "../platform.ts";
import { makeRelay, type OpenSocket } from "../relay.ts";
import { makeServices } from "../services.ts";

type Answer = (init: RequestInit) => Response | Promise<Response>;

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

export const data = (value: unknown, change?: number) => () =>
  Response.json({ data: value, change });
export const refusal = (code: string, status: number) => () =>
  Response.json({ error: { code, message: "The server says why" } }, { status });

export function lateAnswer() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  return { answer: () => promise, resolve };
}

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

export const servicesFor = (connection: Connection, relay: Relay | null = null) =>
  makeServices(
    Layer.succeed(Platform, {
      connection: Effect.succeed(connection),
      keep: () => Effect.void,
      forget: (reason) => Effect.sync(() => forget(reason)),
      timeout: connection.type === "cookie" ? null : "10 seconds",
      unreachable: () => "Is Clanki running?",
      relay,
      reportError,
    }),
  );

export const services = servicesFor({ type: "cookie" });

export const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
});

export const open = <A>(query: Query<A>) =>
  Effect.gen(function* () {
    const entry = query.find(yield* Cache);
    const close = entry.subscribe(() => undefined);
    yield* settle;
    return { read: entry.getState, close };
  });

type FakeRelay = {
  /** One for each socket that was opened. Without `isTold`, the app does not hear of it. */
  breaks: Array<(options: { isTold: boolean }) => void>;
  refuses: boolean;
  /** Set for a server with another handshake, which then only says this. */
  channelVersion: number | null;
};

/** Stands before `server`, which gets the requests for `https://mac.example`. */
export function fakeRelay(server: ReturnType<typeof fakeServer>) {
  const keys = createKeyPair();
  const relay: FakeRelay = {
    breaks: [],
    refuses: false,
    channelVersion: null,
  };
  const openSocket: OpenSocket = (_address, on) => {
    let isBroken = false;
    const end = serveTunnel({
      keys,
      origin: "https://mac.example",
      handle: async ({ url, method, headers, signal }) =>
        server.fetch(url, { method, headers: Object.fromEntries(headers), signal }),
      onError: reportError,
      // Later, as over a network: the server is not done with the handshake when it sends its answer.
      send: (message) =>
        queueMicrotask(() => {
          if (!isBroken) {
            on.message(
              relay.channelVersion === null ? message : Uint8Array.of(relay.channelVersion),
            );
          }
        }),
      close: reportError,
    });
    relay.breaks.push(({ isTold }) => {
      isBroken = true;
      end.closed();
      if (isTold) {
        on.closed(false);
      }
    });
    queueMicrotask(() => (relay.refuses ? on.closed(true) : on.opened()));
    return {
      send: (message) => {
        if (isBroken) {
          return;
        }
        if (typeof message !== "string") {
          end.receive(message);
        } else if (message === PING) {
          on.message(PONG);
        }
      },
      close: () => undefined,
    };
  };
  const address = {
    relay: "relay.example",
    serverId: "server",
    serverKey: formatPublicKey(keys.publicKey),
    deviceToken: "device",
  };
  return {
    relay,
    services: servicesFor({ type: "relay", ...address, token: "a.b" }, makeRelay(openSocket)),
  };
}
