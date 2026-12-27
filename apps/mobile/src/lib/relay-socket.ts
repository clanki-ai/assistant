import { getRandomValues } from "expo-crypto";

import type { OpenSocket } from "@clanki/client/relay";
import { closeCodes, devicePath, SUBPROTOCOL } from "@clanki/contracts/connect/relay";

// The encryption takes its keys from here, and React Native has no `crypto`.
Object.defineProperty(globalThis, "crypto", { value: { getRandomValues }, configurable: true });

function getOrigin(relay: string): string {
  // Metro leaves this out of a release build, because `__DEV__` is false there.
  if (__DEV__ && new URL(`https://${relay}`).hostname === "127.0.0.1") {
    return `ws://${relay}`;
  }
  return `wss://${relay}`;
}

/** When the socket does not open, React Native only tells the status of the answer in this text. */
const REFUSED = /bad response code from server: 403\b/;

export const openRelaySocket: OpenSocket = ({ relay, serverId, deviceToken }, on) => {
  // oxlint-disable-next-line no-restricted-globals -- this carries the requests of `@clanki/client`
  const socket = new WebSocket(`${getOrigin(relay)}${devicePath(serverId)}`, [
    SUBPROTOCOL,
    deviceToken,
  ]);
  socket.addEventListener("open", on.opened);
  socket.addEventListener("message", ({ data }: MessageEvent<string | ArrayBuffer>) =>
    on.message(typeof data === "string" ? data : new Uint8Array(data)),
  );
  socket.addEventListener("close", ({ code, reason }) =>
    on.closed(code === closeCodes.revoked || REFUSED.test(reason)),
  );
  return {
    send: (message) => socket.send(message),
    close: () => socket.close(),
  };
};
