import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const MAX_FAILURES = 10;
const WINDOW_MS = 60_000;
const MAX_KEYS = 1_000;

type Window = { failures: number; endsAt: number };

/** The failed attempts in this process. */
export class FailureLimiter extends Context.Service<
  FailureLimiter,
  { readonly windows: Map<string, Window> }
>()("@clanki/server/auth/FailureLimiter") {
  static readonly layer = Layer.effect(
    this,
    Effect.sync(() => ({ windows: new Map<string, Window>() })),
  );
}

/**
 * Counts a failed attempt, and returns whether the key may still fail this often: 10 times, then too
 * many until a minute has passed.
 */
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
