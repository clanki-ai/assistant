import type { ProviderStatus } from "@clanki/contracts/providers/status";
import * as Effect from "effect/Effect";

import type { ProviderUnavailable } from "./errors.ts";

const STATUS_LIMIT = "4 seconds";

export const reportUnavailable = ({ message }: ProviderUnavailable) =>
  Effect.succeed<ProviderStatus>({ state: "unavailable", message });

/**
 * Always answers, whatever a vendor's program does. That takes the limit, and up to 2 seconds more to
 * end a program that ignores being asked to.
 */
export const checkStatus = ({
  displayName,
  check,
  onError,
}: {
  displayName: string;
  check: Effect.Effect<ProviderStatus>;
  onError?: ((error: unknown) => void) | undefined;
}): Effect.Effect<ProviderStatus> =>
  check.pipe(
    Effect.timeoutOrElse({
      duration: STATUS_LIMIT,
      orElse: () =>
        Effect.succeed<ProviderStatus>({
          state: "unknown",
          message: `Could not check ${displayName}: it did not answer on the server in time.`,
        }),
    }),
    Effect.catchDefect((error) =>
      Effect.sync((): ProviderStatus => {
        onError?.(error);
        return {
          state: "unknown",
          message: `Could not check ${displayName}: something went wrong on the server.`,
        };
      }),
    ),
  );
