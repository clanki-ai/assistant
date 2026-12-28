import { createChannel, type Incoming, OtherChannel, type Transport } from "./channel.ts";
import { answerHeadSchema, decodeHead, encodeHead, type Frame, splitBody } from "./frames.ts";
import { CHANNEL_VERSION, startHandshake } from "./noise.ts";

export { OtherChannel } from "./channel.ts";

type RequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  signal?: AbortSignal;
};

/** The part of `Response` that the apps use. React Native cannot make one from a stream. */
export type Answer = {
  ok: boolean;
  status: number;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
  text: () => Promise<string>;
};

export type Tunnel = Incoming & {
  /** Like `fetch`, for a path of the server. Can be used at once: it waits for the handshake. */
  request: (path: string, options?: RequestOptions) => Promise<Answer>;
};

type Exchange = {
  answer: (answer: Answer) => void;
  fail: (error: Error) => void;
  body: ReadableStreamDefaultController<Uint8Array> | null;
};

async function readText(body: ReadableStream<Uint8Array> | null): Promise<string> {
  if (body === null) {
    return "";
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The end of the app. `serverKey` comes from the pairing link. */
export function openTunnel({
  serverKey,
  ...transport
}: Transport & { serverKey: Uint8Array }): Tunnel {
  const exchanges = new Map<number, Exchange>();
  let lastId = 0;

  const fail = (id: number, error: Error) => {
    const exchange = exchanges.get(id);
    exchanges.delete(id);
    exchange?.body?.error(error);
    exchange?.fail(error);
  };

  const receiveHead = (id: number, exchange: Exchange, payload: Uint8Array) => {
    const { status, headers, hasBody } = decodeHead(answerHeadSchema, payload);
    const body = hasBody
      ? new ReadableStream<Uint8Array>({
          start(controller) {
            exchange.body = controller;
          },
          cancel() {
            if (exchanges.delete(id)) {
              channel.sendFrame("cancel", id);
            }
          },
        })
      : null;
    if (body === null) {
      exchanges.delete(id);
    }
    exchange.answer({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(headers.map(([name, value]): [string, string] => [name, value])),
      body,
      text: () => readText(body),
    });
  };

  const onFrame = ({ type, id, payload }: Frame) => {
    const exchange = exchanges.get(id);
    // The server may still send some of an answer that was cancelled.
    if (!exchange) {
      return;
    }
    switch (type) {
      case "head":
        receiveHead(id, exchange, payload);
        break;
      case "chunk":
        exchange.body?.enqueue(payload);
        break;
      case "end":
        exchanges.delete(id);
        exchange.body?.close();
        break;
      case "cancel":
        fail(id, new Error("The server could not answer"));
        break;
    }
  };

  const handshake = startHandshake(serverKey);
  const channel = createChannel(transport, {
    finishHandshake(message) {
      const [version] = message;
      if (message.length === 1 && version !== undefined && version !== CHANNEL_VERSION) {
        throw new OtherChannel(version < CHANNEL_VERSION);
      }
      return handshake.finish(message).ciphers;
    },
    onFrame,
    onClosed(error) {
      for (const id of exchanges.keys()) {
        fail(id, error);
      }
    },
  });
  channel.send(handshake.message);

  const request: Tunnel["request"] = async (
    path,
    { method = "GET", headers = {}, body, signal } = {},
  ) => {
    const closedBy = channel.closedBy();
    if (closedBy !== null) {
      throw closedBy;
    }
    const aborted = () => new Error("The request was aborted", { cause: signal?.reason });
    if (signal?.aborted) {
      throw aborted();
    }

    lastId += 1;
    const id = lastId;
    const hasBody = body !== undefined;
    const head = { method, path, headers: Object.entries(headers), hasBody };
    return new Promise((resolve, reject) => {
      exchanges.set(id, { answer: resolve, fail: reject, body: null });
      channel.sendFrame("head", id, encodeHead(head));
      if (hasBody) {
        const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
        for (const part of splitBody(bytes)) {
          channel.sendFrame("chunk", id, part);
        }
        channel.sendFrame("end", id);
      }
      signal?.addEventListener("abort", () => {
        if (exchanges.has(id)) {
          channel.sendFrame("cancel", id);
          fail(id, aborted());
        }
      });
    });
  };

  return { request, receive: channel.receive, closed: channel.closed };
}
