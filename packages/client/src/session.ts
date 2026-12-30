import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export type Session = { readonly _: unique symbol };

/** Only decides which screen to show: the server checks every request itself. */
export const Session = Context.Service<
  Session,
  {
    readonly hasEnded: () => boolean;
    readonly setEnded: (hasEnded: boolean) => void;
    readonly subscribe: (listener: () => void) => () => void;
  }
>("@clanki/client/Session");

export const sessionLayer = Layer.effect(
  Session,
  Effect.sync(() => {
    let hasEnded = false;
    const listeners = new Set<() => void>();
    return {
      hasEnded: () => hasEnded,
      setEnded: (next: boolean) => {
        hasEnded = next;
        for (const listener of listeners) {
          listener();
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
