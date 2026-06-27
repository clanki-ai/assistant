export function isTransientFetchError(error: unknown): boolean {
  return error instanceof TypeError && error.message === "Failed to fetch";
}
