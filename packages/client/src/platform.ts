import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

import { type ClientError, Unexpected } from "./errors.ts";

/** Which server to ask, and what shows it the session of this device. */
export type Connection =
  /** The server that the page came from. The browser keeps the cookie, which no script can read. */
  | { readonly type: "cookie" }
  /** `token` is null for the request that asks for one. Together, so that it cannot go elsewhere. */
  | { readonly type: "token"; readonly origin: string; readonly token: string | null };

/** What differs between the web app and the phone app. Each makes one layer of it. */
export class Platform extends Context.Service<
  Platform,
  {
    /** Asked before every request. */
    readonly connection: Effect.Effect<Connection>;
    /** Keeps the connection of a session that was opened. */
    readonly keep: (connection: Connection) => Effect.Effect<void>;
    /** Forgets it, when the session has ended. */
    readonly forget: Effect.Effect<void>;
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
