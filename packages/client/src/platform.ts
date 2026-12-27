import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { type ClientError, type SessionEnded, Unexpected } from "./errors.ts";

export type Connection =
  | { readonly type: "cookie" }
  /** Together, so that a token cannot go to another server. Null for the request that asks for one. */
  | { readonly type: "token"; readonly origin: string; readonly token: string | null };

export type SessionEnd = "signed-out" | "refused";

export class Platform extends Context.Service<
  Platform,
  {
    readonly connection: Effect.Effect<Connection, SessionEnded>;
    readonly keep: (session: { origin: string; token: string }) => Effect.Effect<void>;
    readonly forget: (reason: SessionEnd) => Effect.Effect<void>;
    readonly timeout: Duration.Input | null;
    readonly unreachable: string;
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
