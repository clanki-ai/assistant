import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { type ClientError, type SessionEnded, Unexpected } from "./errors.ts";

/** Which server to ask, and what shows it the session of this device. */
export type Connection =
  /** The server that the page came from. The browser keeps the cookie, which no script can read. */
  | { readonly type: "cookie" }
  /** `token` is null for the request that asks for one. Together, so that it cannot go elsewhere. */
  | { readonly type: "token"; readonly origin: string; readonly token: string | null };

/** Why there is no session any more: the user ended it here, or the server did. */
export type SessionEnd = "signed-out" | "refused";

/** What differs between the web app and the phone app. Each makes one layer of it. */
export class Platform extends Context.Service<
  Platform,
  {
    /** Asked before every request. Fails in an app that is not connected. */
    readonly connection: Effect.Effect<Connection, SessionEnded>;
    /** Keeps the token of a session that was opened. */
    readonly keep: (session: { origin: string; token: string }) => Effect.Effect<void>;
    /** Forgets it, when the session has ended. */
    readonly forget: (reason: SessionEnd) => Effect.Effect<void>;
    /** How long to wait for an answer. Null for an app that leaves this to the browser. */
    readonly timeout: Duration.Input | null;
    /** Tells the user what to check when the server does not answer. */
    readonly unreachable: string;
    /** For mistakes in our own code. */
    readonly reportError: (error: unknown) => void;
  }
>()("@clanki/client/Platform") {}

/** Reports what nobody expected, and makes an error of it that a screen can show. */
export const explain = <A, E extends ClientError, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchDefect(effect, (defect) =>
    Effect.flatMap(Platform, ({ reportError }) => {
      reportError(defect);
      return Effect.fail(new Unexpected());
    }),
  );
