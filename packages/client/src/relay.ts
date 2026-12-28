/** Only for an app that uses it, because the encryption would make every page of the web app larger. */
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";

import { OtherChannel, openTunnel, type Tunnel } from "@clanki/connect/app";
import { parsePublicKey } from "@clanki/connect/keys";
import { PING } from "@clanki/contracts/connect/relay";

import { OtherVersion, Refused } from "./errors.ts";
import type { Relay, RelayAddress } from "./platform.ts";

type RelaySocket = {
  readonly send: (message: string | Uint8Array) => void;
  readonly close: () => void;
};

export type OpenSocket = (
  address: RelayAddress,
  on: {
    readonly opened: () => void;
    readonly message: (message: string | Uint8Array) => void;
    /** Also when it never opened. The relay refuses a device that the server does not know. */
    readonly closed: (wasRefused: boolean) => void;
  },
) => RelaySocket;

/** After a longer silence, the socket can be dead without anybody having told us. */
const TRUSTED_FOR = 5000;
const PONG_TIMEOUT = "2 seconds";

type Link = {
  readonly key: string;
  readonly request: Tunnel["request"];
  readonly isAlive: Effect.Effect<boolean>;
  readonly end: () => void;
};

const keyOf = ({ relay, serverId, serverKey, deviceToken }: RelayAddress) =>
  [relay, serverId, serverKey, deviceToken].join(" ");

/** Shares one tunnel between all requests, and opens a new one after it broke. */
export function makeRelay(openSocket: OpenSocket): Relay {
  let current: Link | null = null;

  const openLink = (address: RelayAddress, clock: Clock.Clock): Link => {
    const serverKey = parsePublicKey(address.serverKey);
    if (!serverKey) {
      throw new Error("The key of the server is not a public key");
    }
    let isOpen = false;
    let wasRefused = false;
    let heardAt = clock.currentTimeMillisUnsafe();
    const heard = Latch.makeUnsafe(true);
    /** The channel sends the rest only after the answer to this. */
    let handshake: Uint8Array | null = null;

    const hear = () => {
      heardAt = clock.currentTimeMillisUnsafe();
      heard.openUnsafe();
    };
    const end = () => {
      if (current === link) {
        current = null;
      }
      tunnel.closed();
      socket.close();
      heard.openUnsafe();
    };

    const tunnel = openTunnel({
      serverKey,
      send: (message) => {
        if (isOpen) {
          socket.send(message);
        } else {
          handshake = message;
        }
      },
      close: end,
    });
    const socket = openSocket(address, {
      opened: () => {
        isOpen = true;
        hear();
        if (handshake) {
          socket.send(handshake);
        }
      },
      message: (message) => {
        hear();
        if (typeof message !== "string") {
          tunnel.receive(message);
        }
      },
      closed: (refused) => {
        wasRefused = refused;
        end();
      },
    });

    const link: Link = {
      key: keyOf(address),
      request: async (path, options) => {
        try {
          return await tunnel.request(path, options);
        } catch (error) {
          if (error instanceof OtherChannel) {
            throw new OtherVersion(error.isServerOlder ? "server" : "app");
          }
          throw wasRefused
            ? new Refused({
                // Not `unauthorized`: only the server itself can end the session.
                code: "relay_refused",
                message:
                  "Connect does not let this phone in. Its link was used or is too old, or the phone was removed on your computer. If it was removed, sign out in Settings.",
              })
            : error;
        }
      },
      isAlive: Effect.suspend(() => {
        if (clock.currentTimeMillisUnsafe() - heardAt < TRUSTED_FOR) {
          return Effect.succeed(true);
        }
        heard.closeUnsafe();
        if (isOpen) {
          socket.send(PING);
        }
        return heard.await.pipe(
          Effect.as(true),
          Effect.timeoutOrElse({ duration: PONG_TIMEOUT, orElse: () => Effect.succeed(false) }),
        );
      }),
      end,
    };
    return link;
  };

  return {
    tunnelTo: Effect.fnUntraced(function* (address) {
      const clock = yield* Clock.Clock;
      for (;;) {
        current ??= openLink(address, clock);
        const link: Link = current;
        const isUsable: boolean = link.key === keyOf(address) && (yield* link.isAlive);
        // Meanwhile it can have ended, and another request can have opened a new one.
        if (isUsable && current === link) {
          return link.request;
        }
        link.end();
      }
    }),
  };
}
