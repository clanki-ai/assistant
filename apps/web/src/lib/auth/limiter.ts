const MAX_FAILURES = 10;
const WINDOW_MS = 60_000;
const MAX_KEYS = 1_000;

/** Counts failed attempts in this process: 10 for each key, then too many until a minute has passed. */
export function createFailureLimiter() {
  const windows = new Map<string, { failures: number; endsAt: number }>();

  return {
    /** Returns whether the key may still fail this often. */
    countFailure(key: string): boolean {
      const now = Date.now();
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
    },
  };
}
