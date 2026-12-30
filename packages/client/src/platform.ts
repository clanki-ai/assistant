import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Tunnel } from "@clanki/connect/app";

import { type ClientError, type SessionEnded, Unexpected } from "./errors.ts";

/** Where a server is that has no address of its own. All of it comes from the pairing link. */
const relayAddressSchema = Schema.Struct({
  /** The host of the relay, such as `connect.clanki.ai`. */
  relay: Schema.String,
  serverId: Schema.String,
  /** Proves that the other end is the server, and not the relay. */
  serverKey: Schema.String,
  /** Lets this device through the relay. The server itself asks for the token of the session. */
  deviceToken: Schema.String,
  /** Only for a guest: the name of the space, as it was when they got their link. */
  space: Schema.optionalKey(Schema.String),
});
export type RelayAddress = typeof relayAddressSchema.Type;

/** Together with where the server is, so that a token cannot go to another one. */
export const serverSessionSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("token"),
    origin: Schema.String,
    token: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("relay"),
    ...relayAddressSchema.fields,
    token: Schema.String,
  }),
]);
export type ServerSession = typeof serverSessionSchema.Type;

/** The token is null for the request that asks for one. */
export type Connection =
  | { readonly type: "cookie" }
  | { readonly type: "token"; readonly origin: string; readonly token: string | null }
  | ({ readonly type: "relay"; readonly token: string | null } & RelayAddress);

/** The name of the space that this device is a guest of, or null when it is the owner's. */
export const getSpace = (connection: Connection) =>
  connection.type === "relay" ? (connection.space ?? null) : null;

export type Relay = {
  readonly tunnelTo: (address: RelayAddress) => Effect.Effect<Tunnel["request"]>;
};

export type SessionEnd = "signed-out" | "refused";

export type Platform = { readonly _: unique symbol };

export const Platform = Context.Service<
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
>("@clanki/client/Platform");

export const explain = <A, E extends ClientError, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchDefect(effect, (defect) =>
    Effect.flatMap(Platform, ({ reportError }) => {
      reportError(defect);
      return Effect.fail(new Unexpected());
    }),
  );
