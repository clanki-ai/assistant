const TRANSIENT_FETCH_MESSAGES = new Set(["Failed to fetch", "Load failed"]);

export function isTransientFetchError(error: unknown): boolean {
  return error instanceof TypeError && TRANSIENT_FETCH_MESSAGES.has(error.message);
}
