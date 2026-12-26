import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/**
 * Whether the server said that this device has no session. It only decides which screen to show: the
 * server checks every request itself.
 */
export class Session extends Context.Service<
  Session,
  {
    readonly hasEnded: () => boolean;
    readonly setEnded: (hasEnded: boolean) => void;
    readonly subscribe: (listener: () => void) => () => void;
  }
>()("@clanki/client/Session") {
  static readonly layer = Layer.effect(
    this,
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
}
