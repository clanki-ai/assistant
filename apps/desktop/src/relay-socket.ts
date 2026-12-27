import { WebSocket } from "ws";

import type { OpenSocket } from "@clanki/client/relay";
import { closeCodes, devicePath, SUBPROTOCOL } from "@clanki/contracts/connect/relay";

const OPEN_TIMEOUT_MS = 10_000;

/** Not Node's own `WebSocket`, which does not tell that the relay answered with 403. */
export function createRelaySocket(allowLocal: boolean): OpenSocket {
  return ({ relay, serverId, deviceToken }, on) => {
    const isLocal = allowLocal && new URL(`https://${relay}`).hostname === "127.0.0.1";
    const socket = new WebSocket(
      `${isLocal ? "ws" : "wss"}://${relay}${devicePath(serverId)}`,
      [SUBPROTOCOL, deviceToken],
      { handshakeTimeout: OPEN_TIMEOUT_MS },
    );
    let wasRefused = false;
    socket.on("open", on.opened);
    socket.on("message", (data, isBinary) => {
      if (data instanceof Uint8Array) {
        on.message(isBinary ? data : data.toString());
      }
    });
    socket.on("unexpected-response", (_request, { statusCode }) => {
      wasRefused = statusCode === 403;
      socket.terminate();
    });
    // `close` follows, and Node would otherwise end the app.
    socket.on("error", () => undefined);
    socket.on("close", (code) => on.closed(wasRefused || code === closeCodes.revoked));
    return {
      send: (message) => socket.send(message),
      close: () => socket.close(),
    };
  };
}
