import { setTimeout as sleep } from "node:timers/promises";

import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { serveTunnel } from "@clanki/connect/server";
import {
  closeCodes,
  joinFrame,
  MAX_DEVICES,
  PING,
  relayMessageSchema,
  serverMessageSchema,
  serverPath,
  splitFrame,
  type RelayMessage,
  type RelayTerms,
} from "@clanki/contracts/connect/relay";
import { parseOrNull } from "@clanki/contracts/parse";

import { getConfig } from "#/config/index.ts";
import { TUNNEL_ORIGIN } from "#/lib/auth-policy.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { listRelayDevices, readMaxDevices, saveMaxDevices } from "./devices.ts";
import { getConnectKeys } from "./keys.ts";

/** Answers a request of the device that has the token with this hash. */
export type AnswerDevice = (request: Request, device: string) => Promise<Response>;

/** What the relay says about this server. */
export type RelayNews = {
  onConnected: (needsAccount: boolean) => void;
  onNoAccount: () => void;
};

const CHALLENGE_TIMEOUT = "20 seconds";
const PING_PAUSE = "30 seconds";
const DEVICES_PAUSE = "1 second";
const MAX_QUEUED_BYTES = 1024 * 1024;
const QUEUE_PAUSE_MS = 10;

const relayMessageJsonSchema = Schema.fromJsonString(relayMessageSchema);
const encodeMessage = Schema.encodeSync(Schema.fromJsonString(serverMessageSchema));

async function waitForRoom(socket: WebSocket): Promise<void> {
  while (socket.readyState === WebSocket.OPEN && socket.bufferedAmount > MAX_QUEUED_BYTES) {
    await sleep(QUEUE_PAUSE_MS);
  }
}

/** What went wrong can hold a header, such as the token of a session. The handler reports its own. */
function reportFailure() {
  captureUnexpectedError(new Error("A request through Connect was not answered completely"));
}

function openSocket(answer: AnswerDevice, { onNoAccount }: RelayNews) {
  const { channel, identity } = getConnectKeys();
  const socket = new WebSocket(`${getConfig().connectRelay}${serverPath(identity.serverId)}`);
  socket.binaryType = "arraybuffer";
  const tunnels = new Map<number, ReturnType<typeof serveTunnel>>();
  const accepted: Deferred.Deferred<RelayTerms> = Deferred.makeUnsafe();
  const hasEnded: Deferred.Deferred<void> = Deferred.makeUnsafe();
  let terms: RelayTerms = { needsAccount: false, maxDevices: MAX_DEVICES };
  const accept = () => {
    Deferred.doneUnsafe(accepted, Effect.succeed(terms));
  };
  const heard = { sinceLastPing: true };

  const openTunnel = (connection: number, device: string) =>
    serveTunnel({
      keys: channel,
      origin: TUNNEL_ORIGIN,
      handle: (request) => answer(request, device),
      onError: reportFailure,
      send: (data) => {
        socket.send(joinFrame(connection, data));
        return waitForRoom(socket);
      },
      close: () => {
        tunnels.delete(connection);
        socket.send(encodeMessage({ type: "close", connection }));
      },
    });

  const onMessage = (message: RelayMessage) => {
    switch (message.type) {
      case "challenge": {
        socket.send(JSON.stringify(identity.prove(message.nonce)));
        if (message.terms) {
          ({ terms } = message);
        } else {
          accept();
        }
        break;
      }
      case "open": {
        tunnels.set(message.connection, openTunnel(message.connection, message.device));
        break;
      }
      case "close": {
        tunnels.get(message.connection)?.closed();
        tunnels.delete(message.connection);
        break;
      }
      case "accepted": {
        accept();
        break;
      }
    }
  };

  socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    heard.sinceLastPing = true;
    if (data instanceof ArrayBuffer) {
      const frame = splitFrame(new Uint8Array(data));
      if (frame) {
        tunnels.get(frame.connection)?.receive(frame.data);
      }
      return;
    }
    // Null for the answer to a ping.
    const message = parseOrNull(relayMessageJsonSchema, data);
    if (message) {
      onMessage(message);
    }
  });
  const end = () => {
    Deferred.doneUnsafe(hasEnded, Effect.void);
  };
  socket.addEventListener("close", ({ code }) => {
    if (code === closeCodes.noAccount) {
      onNoAccount();
    }
    end();
  });
  socket.addEventListener("error", end);

  const close = () => {
    socket.close();
    for (const tunnel of tunnels.values()) {
      tunnel.closed();
    }
    tunnels.clear();
  };
  return { socket, accepted, hasEnded, heard, close };
}

type Open = ReturnType<typeof openSocket>;

/** Ends when the relay is silent, because a broken network does not always close the socket. */
const checkSilence = Effect.fnUntraced(function* ({ socket, heard }: Open) {
  while (heard.sinceLastPing) {
    heard.sinceLastPing = false;
    socket.send(PING);
    yield* Effect.sleep(PING_PAUSE);
  }
});

/** Looks again and again, because `clanki link --connect` is another process, and because links expire. */
const keepDevicesCurrent = Effect.fnUntraced(function* (
  { socket }: Open,
  { needsAccount, maxDevices }: RelayTerms,
  { onConnected }: RelayNews,
) {
  if (maxDevices !== (yield* readMaxDevices)) {
    yield* saveMaxDevices(maxDevices);
  }
  let sent = "";
  for (;;) {
    const devices = (yield* listRelayDevices).slice(0, maxDevices);
    const message = encodeMessage({ type: "devices", devices });
    if (message !== sent) {
      socket.send(message);
      sent = message;
    }
    onConnected(needsAccount);
    yield* Effect.sleep(DEVICES_PAUSE);
  }
});

/** Runs until the connection has ended. */
export const holdRelaySocket = Effect.fnUntraced(function* (answer: AnswerDevice, news: RelayNews) {
  yield* Effect.acquireUseRelease(
    Effect.sync(() => openSocket(answer, news)),
    (open) =>
      Effect.raceFirst(
        Deferred.await(open.hasEnded),
        Effect.gen(function* () {
          const terms = yield* Effect.timeoutOption(
            Deferred.await(open.accepted),
            CHALLENGE_TIMEOUT,
          );
          if (Option.isSome(terms)) {
            yield* Effect.raceFirst(
              checkSilence(open),
              keepDevicesCurrent(open, terms.value, news),
            );
          }
        }),
      ),
    (open) => Effect.sync(open.close),
  );
});
