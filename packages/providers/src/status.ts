import type { ProviderStatus } from "@clanki/contracts/providers/status";

const STATUS_LIMIT_MS = 4_000;

/** Always answers, and in time, whatever a vendor's program does. */
export async function checkStatus(options: {
  displayName: string;
  check: () => Promise<ProviderStatus>;
  onError?: ((error: unknown) => void) | undefined;
  limitMs?: number;
}): Promise<ProviderStatus> {
  const { displayName, check, onError, limitMs = STATUS_LIMIT_MS } = options;
  const late = Promise.withResolvers<ProviderStatus>();
  const timer = setTimeout(
    () =>
      late.resolve({
        state: "unknown",
        message: `Could not check ${displayName}: it did not answer on the server in time.`,
      }),
    limitMs,
  );
  try {
    return await Promise.race([check(), late.promise]);
  } catch (error) {
    onError?.(error);
    return {
      state: "unknown",
      message: `Could not check ${displayName}: something went wrong on the server.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
