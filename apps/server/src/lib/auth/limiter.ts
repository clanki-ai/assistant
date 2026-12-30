import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const MAX_FAILURES = 10;
const WINDOW_MS = 60_000;
const MAX_KEYS = 1_000;

type Window = { failures: number; endsAt: number };

export type FailureLimiter = { readonly _: unique symbol };

export const FailureLimiter = Context.Service<
  FailureLimiter,
  { readonly windows: Map<string, Window> }
>("@clanki/server/auth/FailureLimiter");

export const failureLimiterLayer = Layer.sync(FailureLimiter, () => ({
  windows: new Map<string, Window>(),
}));

export const countFailure = Effect.fnUntraced(function* (key: string) {
  const { windows } = yield* FailureLimiter;
  const now = yield* Clock.currentTimeMillis;
  let window = windows.get(key);
  if (!window || window.endsAt <= now) {
    window = { failures: 0, endsAt: now + WINDOW_MS };
    windows.delete(key);
    windows.set(key, window);
  }
  window.failures++;

  // The oldest is first.
  if (windows.size > MAX_KEYS) {
    const [oldest] = windows.keys();
    if (oldest !== undefined) {
      windows.delete(oldest);
    }
  }
  return window.failures <= MAX_FAILURES;
});
