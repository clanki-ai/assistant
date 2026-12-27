import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import type { Tunnel } from "@clanki/connect/app";

import { type ClientError, type SessionEnded, Unexpected } from "./errors.ts";

/** Where a server is that has no address of its own. All of it comes from the pairing link. */
export type RelayAddress = {
  /** The host of the relay, such as `connect.clanki.ai`. */
  readonly relay: string;
  readonly serverId: string;
  /** Proves that the other end is the server, and not the relay. */
  readonly serverKey: string;
  /** Lets this device through the relay. The server itself asks for the token of the session. */
  readonly deviceToken: string;
};

/** Together with where the server is, so that a token cannot go to another one. */
export type ServerSession =
  | { readonly type: "token"; readonly origin: string; readonly token: string }
  | ({ readonly type: "relay"; readonly token: string } & RelayAddress);

/** The token is null for the request that asks for one. */
export type Connection =
  | { readonly type: "cookie" }
  | { readonly type: "token"; readonly origin: string; readonly token: string | null }
  | ({ readonly type: "relay"; readonly token: string | null } & RelayAddress);

export type Relay = {
  readonly tunnelTo: (address: RelayAddress) => Effect.Effect<Tunnel["request"]>;
};

export type SessionEnd = "signed-out" | "refused";

export class Platform extends Context.Service<
  Platform,
  {
    readonly connection: Effect.Effect<Connection, SessionEnded>;
    readonly keep: (session: ServerSession) => Effect.Effect<void>;
    readonly forget: (reason: SessionEnd) => Effect.Effect<void>;
    readonly timeout: Duration.Input | null;
    readonly unreachable: (connection: Connection) => string;
    /** From `makeRelay()`. Null for an app that has no connections of the type `relay`. */
    readonly relay: Relay | null;
    readonly reportError: (error: unknown) => void;
  }
>()("@clanki/client/Platform") {}

export const explain = <A, E extends ClientError, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchDefect(effect, (defect) =>
    Effect.flatMap(Platform, ({ reportError }) => {
      reportError(defect);
      return Effect.fail(new Unexpected());
    }),
  );
