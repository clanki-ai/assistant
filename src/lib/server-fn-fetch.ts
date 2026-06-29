import { isTransientFetchError } from "#/lib/transient-fetch-error.ts";

type TransientFetchRetryOptions = {
  enabled?: boolean;
  maxAttempts?: number;
  delayMs?: number;
};

const DEFAULT_OPTIONS: Required<Pick<TransientFetchRetryOptions, "maxAttempts" | "delayMs">> = {
  maxAttempts: 3,
  delayMs: 100,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps fetch with short retries for transient network failures (Vite HMR,
 * mobile Safari "Load failed", navigation-aborted server function calls).
 * TanStack Start calls this for every client-side server function request.
 */
export function createTransientRetryFetch(
  baseFetch: typeof fetch = fetch,
  options: TransientFetchRetryOptions = {},
): typeof fetch {
  const enabled = options.enabled ?? true;
  if (!enabled) {
    return baseFetch;
  }

  const { maxAttempts, delayMs } = { ...DEFAULT_OPTIONS, ...options };

  return async (input, init) => {
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await baseFetch(input, init);
      } catch (error) {
        lastError = error;
        if (!isTransientFetchError(error) || attempt === maxAttempts) {
          throw error;
        }

        await sleep(delayMs * attempt);
      }
    }

    throw lastError;
  };
}

export const transientRetryFetch = createTransientRetryFetch();
