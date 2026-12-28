import { describe, expect, it, vi } from "vite-plus/test";

import { openTunnel } from "./app.ts";
import type { Incoming } from "./channel.ts";
import { createKeyPair, type KeyPair, formatPublicKey, parsePublicKey } from "./keys.ts";
import { CHANNEL_VERSION } from "./noise.ts";
import { serveTunnel } from "./server.ts";

type Handler = (request: Request) => Response | Promise<Response>;
type Options = {
  keys?: KeyPair;
  serverKey?: Uint8Array;
  /** What the server waits for after each message. */
  room?: () => Promise<void>;
  carry?: (message: Uint8Array, pass: (message: Uint8Array) => void) => void;
};

/** Both ends in one process. `carry` gets each message, and passes it on when it likes. */
function connect(
  handle: Handler,
  {
    keys = createKeyPair(),
    serverKey = keys.publicKey,
    room = async () => {},
    carry = (message, pass) => pass(message),
  }: Options = {},
) {
  const sizes: number[] = [];
  const onError = vi.fn<(error: unknown) => void>();
  const appRefused = vi.fn<(error: Error) => void>();
  const serverRefused = vi.fn<(error: Error) => void>();
  const close = () => {
    app.closed();
    server.closed();
  };
  const sendTo = (end: () => Incoming) => (message: Uint8Array) => {
    sizes.push(message.length);
    queueMicrotask(() => carry(message, (passed) => end().receive(passed)));
  };
  const sendToApp = sendTo(() => app);
  const server = serveTunnel({
    keys,
    origin: "http://clanki.test",
    handle: async (request) => handle(request),
    onError,
    send: async (message) => {
      sendToApp(message);
      await room();
    },
    close(error) {
      serverRefused(error);
      close();
    },
  });
  const app = openTunnel({
    serverKey,
    send: sendTo(() => server),
    close(error) {
      appRefused(error);
      close();
    },
  });
  return { app, close, sizes, onError, appRefused, serverRefused };
}

const echo: Handler = async (request) => {
  const { pathname, search } = new URL(request.url);
  return Response.json(
    { to: `${request.method} ${pathname}${search}`, body: await request.text() },
    { status: 201, headers: { "x-seen": request.headers.get("x-sent") ?? "" } },
  );
};

/** An event stream that never ends by itself. */
function eventStream() {
  const cancelled = vi.fn<() => void>();
  const signals: AbortSignal[] = [];
  const handle: Handler = ({ signal }) => {
    signals.push(signal);
    return new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => controller.enqueue(new TextEncoder().encode("data: 1\n\n")),
        cancel: cancelled,
      }),
    );
  };
  return { handle, cancelled, signals };
}

describe("the tunnel", () => {
  it("carries a request and its answer", async () => {
    const { app } = connect(echo);
    const answer = await app.request("/api/chats?all=1", {
      method: "POST",
      headers: { "x-sent": "yes" },
      body: "héllo",
    });
    expect(answer).toMatchObject({ ok: true, status: 201 });
    expect(answer.headers.get("x-seen")).toBe("yes");
    expect(JSON.parse(await answer.text())).toStrictEqual({
      to: "POST /api/chats?all=1",
      body: "héllo",
    });
  });

  it("gives an answer without a body", async () => {
    const { app } = connect(() => new Response(null, { status: 204 }));
    const answer = await app.request("/api/chats/1", { method: "DELETE" });
    expect(answer).toMatchObject({ status: 204, body: null });
    expect(await answer.text()).toBe("");
  });

  it("answers requests in the order in which they are ready", async () => {
    const slow = Promise.withResolvers<Response>();
    const { app } = connect(async (request) =>
      request.url.endsWith("/slow") ? slow.promise : new Response("fast"),
    );
    const slowAnswer = app.request("/slow");
    const fastAnswer = await app.request("/fast");
    expect(await fastAnswer.text()).toBe("fast");
    slow.resolve(new Response("slow"));
    expect(await (await slowAnswer).text()).toBe("slow");
  });

  it("splits bodies that are larger than one message", async () => {
    const { app, sizes } = connect(async (request) => new Response(await request.bytes()));
    const body = new Uint8Array(200_000).map((_, index) => index % 251);
    const answer = await app.request("/", { method: "POST", body });
    expect(await new Response(answer.body).bytes()).toStrictEqual(body);
    expect(Math.max(...sizes)).toBe(65_535);
  });

  it("reads on in an answer only when the connection has room", async () => {
    const room = Promise.withResolvers<undefined>();
    let reads = 0;
    const handle: Handler = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            reads += 1;
            controller.enqueue(new Uint8Array(100_000));
            if (reads === 50) {
              controller.close();
            }
          },
        }),
      );
    const { app } = connect(handle, { room: async () => room.promise });
    const { body } = await app.request("/");
    const reader = body?.getReader();
    await reader?.read();
    // Enough turns for the server to read everything if it did not wait.
    for (let turn = 0; turn < 1_000; turn += 1) {
      await Promise.resolve();
    }
    // The part that waits, and what the streams in between read ahead.
    expect(reads).toBeLessThan(5);

    room.resolve(undefined);
    while (!(await reader?.read())?.done) {
      // Until the end.
    }
    expect(reads).toBe(50);
  });

  it("stops an event stream that the app aborts", async () => {
    const { handle, cancelled, signals } = eventStream();
    const { app, onError } = connect(handle);
    const gone = new AbortController();
    const { body } = await app.request("/events", { signal: gone.signal });
    const reader = body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe("data: 1\n\n");
    const next = reader?.read();
    expect(cancelled).not.toHaveBeenCalled();

    gone.abort();
    await expect(next).rejects.toThrow("The request was aborted");
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(signals[0]?.aborted).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it("stops an event stream that the app stops reading", async () => {
    const { handle, cancelled } = eventStream();
    const { app } = connect(handle);
    const { body } = await app.request("/events");
    await body?.cancel();
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
  });

  it("does not wait for an answer after an abort", async () => {
    const { app } = connect(() => new Promise(() => {}));
    const gone = new AbortController();
    const waiting = app.request("/", { signal: gone.signal });
    gone.abort();
    await expect(waiting).rejects.toThrow("The request was aborted");
  });

  it("fails only the request that the server failed at", async () => {
    const failure = new Error("Broken");
    const { app, onError } = connect((request) => {
      if (request.url.endsWith("/broken")) {
        throw failure;
      }
      return new Response("fine");
    });
    await expect(app.request("/broken")).rejects.toThrow("The server could not answer");
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
    expect(await (await app.request("/")).text()).toBe("fine");
  });

  it("does not let the app choose the host", async () => {
    const handle = vi.fn<Handler>((request) => new Response(new URL(request.url).host));
    const { app } = connect(handle);
    await expect(app.request(".evil.test/")).rejects.toThrow("The server could not answer");
    expect(handle).not.toHaveBeenCalled();
    expect(await (await app.request("//evil.test/")).text()).toBe("clanki.test");
  });

  it("fails everything that waits when the connection closes", async () => {
    const { handle, signals } = eventStream();
    const { app, close } = connect(async (request) =>
      request.url.endsWith("/events") ? handle(request) : new Promise<Response>(() => {}),
    );
    const waiting = app.request("/waiting");
    const { body } = await app.request("/events");
    const reader = body?.getReader();
    await reader?.read();
    const next = reader?.read();
    close();
    await expect(waiting).rejects.toThrow("The encrypted connection was closed");
    await expect(next).rejects.toThrow("The encrypted connection was closed");
    await expect(app.request("/")).rejects.toThrow("The encrypted connection was closed");
    expect(signals[0]?.aborted).toBe(true);
  });
});

it("tells an app with another handshake which version the server has", () => {
  const send = vi.fn<(message: Uint8Array) => void>();
  const server = serveTunnel({
    keys: createKeyPair(),
    origin: "http://clanki.test",
    handle: () => Promise.reject(new Error("Not reached")),
    onError: vi.fn<(error: unknown) => void>(),
    send,
    close: vi.fn<(error: Error) => void>(),
  });
  server.receive(new Uint8Array(48).fill(7));
  expect(send).toHaveBeenCalledExactlyOnceWith(Uint8Array.of(CHANNEL_VERSION));
});

describe("what is not from the other end", () => {
  // The first two messages are the handshake, and the third one is the request.
  it.each([
    [
      "changed",
      (message: Uint8Array) => [message.with(message.length - 1, (message.at(-1) ?? 0) ^ 1)],
    ],
    ["repeated", (message: Uint8Array) => [message, message]],
  ])("refuses a message that was %s", async (_, attack) => {
    let count = 0;
    const handle = vi.fn<Handler>(async () => new Promise<Response>(() => {}));
    const { app, serverRefused } = connect(handle, {
      carry(message, pass) {
        count += 1;
        for (const passed of count === 3 ? attack(message) : [message]) {
          pass(passed);
        }
      },
    });
    await expect(app.request("/")).rejects.toThrow("The encrypted connection was closed");
    expect(serverRefused).toHaveBeenCalledOnce();
  });

  it("refuses an app that expects another server", async () => {
    const handle = vi.fn<Handler>();
    const { app, serverRefused } = connect(handle, { serverKey: createKeyPair().publicKey });
    await expect(app.request("/")).rejects.toThrow("The encrypted connection was closed");
    expect(serverRefused).toHaveBeenCalledOnce();
    expect(handle).not.toHaveBeenCalled();
  });

  it("refuses an answer from someone without the key of the server", async () => {
    const sent: Uint8Array[] = [];
    const close = vi.fn<(error: Error) => void>();
    const app = openTunnel({
      serverKey: createKeyPair().publicKey,
      send(message) {
        sent.push(message);
      },
      close,
    });
    const waiting = app.request("/", { headers: { authorization: "Bearer secret" } });
    app.receive(Uint8Array.from([...createKeyPair().publicKey, ...new Uint8Array(16)]));
    await expect(waiting).rejects.toThrow("The encrypted connection was refused");
    expect(close).toHaveBeenCalledOnce();
    // Only the start of the handshake.
    expect(sent).toHaveLength(1);
  });
});

describe("public keys as text", () => {
  it("reads what it wrote, and nothing else", () => {
    const { publicKey } = createKeyPair();
    const text = formatPublicKey(publicKey);
    expect(text).toMatch(/^[\w-]{43}$/);
    expect(parsePublicKey(text)).toStrictEqual(publicKey);
    expect(parsePublicKey(text.slice(0, -4))).toBeNull();
    expect(parsePublicKey("no key!")).toBeNull();
  });
});
