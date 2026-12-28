import { createChannel, type Incoming, type Transport } from "./channel.ts";
import { decodeHead, encodeHead, type Frame, requestHeadSchema, splitBody } from "./frames.ts";
import type { KeyPair } from "./keys.ts";
import { answerHandshake, CHANNEL_VERSION } from "./noise.ts";

type ServerEnd = Transport & {
  keys: KeyPair;
  /** Where the requests seem to go to, such as `http://127.0.0.1:4310`. The app cannot change it. */
  origin: string;
  handle: (request: Request) => Promise<Response>;
  /** Gets what `handle` or the body of its response failed with. The app only learns that it did. */
  onError: (error: unknown) => void;
};

type Exchange = {
  gone: AbortController;
  /** Kept because its signal goes silent when Node frees the request, also for who still listens. */
  request: Request | null;
  upload: ReadableStreamDefaultController<Uint8Array> | null;
};

/**
 * The server's end, for one app. The handshake does not tell who the app is: that is up to `handle`,
 * as for any other request.
 */
export function serveTunnel({ keys, origin, handle, onError, ...transport }: ServerEnd): Incoming {
  const exchanges = new Map<number, Exchange>();

  const toRequest = (exchange: Exchange, payload: Uint8Array): Request => {
    const { method, path, headers, hasBody } = decodeHead(requestHeadSchema, payload);
    // The types of the DOM leave out `duplex`.
    const init: RequestInit & { duplex?: "half" } = {
      method,
      headers: headers.map(([name, value]): [string, string] => [name, value]),
      signal: exchange.gone.signal,
    };
    if (hasBody) {
      init.duplex = "half";
      init.body = new ReadableStream<Uint8Array>({
        start(controller) {
          exchange.upload = controller;
        },
        cancel() {
          exchange.upload = null;
        },
      });
    }
    return new Request(`${origin}${path}`, init);
  };

  const answer = async (id: number, exchange: Exchange, payload: Uint8Array) => {
    const request = toRequest(exchange, payload);
    exchange.request = request;
    const { status, headers, body } = await handle(request);
    const head = { status, headers: [...headers], hasBody: body !== null };
    channel.sendFrame("head", id, encodeHead(head));
    if (body !== null) {
      const write = async (chunk: Uint8Array) => {
        for (const part of splitBody(chunk)) {
          channel.sendFrame("chunk", id, part);
          await channel.waitForRoom();
        }
      };
      // Also cancels the body when the app is gone.
      await body.pipeTo(new WritableStream({ write }), { signal: exchange.gone.signal });
      channel.sendFrame("end", id);
    }
  };

  const begin = (id: number, payload: Uint8Array) => {
    const exchange: Exchange = { gone: new AbortController(), request: null, upload: null };
    exchanges.set(id, exchange);
    answer(id, exchange, payload)
      .catch((error: unknown) => {
        if (!exchange.gone.signal.aborted) {
          onError(error);
          channel.sendFrame("cancel", id);
        }
      })
      .finally(() => {
        exchanges.delete(id);
      });
  };

  const abort = (exchange: Exchange, error: Error) => {
    exchange.gone.abort(error);
    exchange.upload?.error(error);
    exchange.upload = null;
  };

  const onFrame = ({ type, id, payload }: Frame) => {
    const exchange = exchanges.get(id);
    if (type === "head") {
      if (exchange) {
        throw new Error("Two requests with the same number");
      }
      begin(id, payload);
      return;
    }
    // The app may still send some of a request that has its answer.
    if (!exchange) {
      return;
    }
    switch (type) {
      case "chunk":
        exchange.upload?.enqueue(payload);
        break;
      case "end":
        exchange.upload?.close();
        exchange.upload = null;
        break;
      case "cancel":
        abort(exchange, new Error("The app cancelled the request"));
        break;
    }
  };

  const channel = createChannel(transport, {
    finishHandshake(message) {
      try {
        const handshake = answerHandshake(keys, message);
        channel.send(handshake.answer);
        return handshake.ciphers;
      } catch (error) {
        // An app with another version cannot read more than this, which is not encrypted.
        channel.send(Uint8Array.of(CHANNEL_VERSION));
        throw error;
      }
    },
    onFrame,
    onClosed(error) {
      for (const exchange of exchanges.values()) {
        abort(exchange, error);
      }
    },
  });

  return { receive: channel.receive, closed: channel.closed };
}
