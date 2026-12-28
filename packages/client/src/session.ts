import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { OlderSide } from "./errors.ts";

/** Only decides which screen to show: the server checks every request itself. */
export class Session extends Context.Service<
  Session,
  {
    readonly hasEnded: () => boolean;
    readonly setEnded: (hasEnded: boolean) => void;
    /** Null when the app and the server have the same version, as far as we know. */
    readonly olderSide: () => OlderSide | null;
    readonly setOlderSide: (side: OlderSide | null) => void;
    readonly subscribe: (listener: () => void) => () => void;
  }
>()("@clanki/client/Session") {
  static readonly layer = Layer.effect(
    this,
    Effect.sync(() => {
      let hasEnded = false;
      let olderSide: OlderSide | null = null;
      const listeners = new Set<() => void>();
      const tell = () => {
        for (const listener of listeners) {
          listener();
        }
      };
      return {
        hasEnded: () => hasEnded,
        setEnded: (next: boolean) => {
          hasEnded = next;
          tell();
        },
        olderSide: () => olderSide,
        setOlderSide: (side: OlderSide | null) => {
          if (side !== olderSide) {
            olderSide = side;
            tell();
          }
        },
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      };
    }),
  );
}
