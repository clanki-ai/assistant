import * as Effect from "effect/Effect";

import { requireCaller, type Callers } from "#/lib/api/authenticated.ts";
import { handleApiError } from "#/lib/api/response.ts";
import type { Access } from "#/lib/auth-policy.ts";
import { runEffect, type Services } from "#/lib/services.ts";
import type { AppError } from "@clanki/contracts/errors";

/** Not a plain `AppError`: in a union it hides the other errors, so that `catchTag()` cannot find them. */
export type TaggedAppError = AppError & { readonly _tag: string };

/**
 * Checks the session itself, so a gap in the request middleware does not expose data. Goes on when the
 * sender leaves, and when the server stops only if it is `uninterruptible`.
 */
export async function runForCaller<A extends Access>(
  request: Request,
  access: A,
  work: (caller: Callers[A]) => Effect.Effect<Response, TaggedAppError, Services>,
  options: { uninterruptible: boolean },
): Promise<Response> {
  const checks: {
    [Name in Access]: (request: Request) => Effect.Effect<Callers[Name], TaggedAppError, Services>;
  } = requireCaller;
  try {
    return await runEffect(Effect.flatMap(checks[access](request), work), options);
  } catch (error) {
    return handleApiError(error);
  }
}

/** Ends the work when the sender leaves, for work that is of no use to anybody then. */
export const whileSenderWaits = <A, E, R>(request: Request, work: Effect.Effect<A, E, R>) =>
  Effect.raceFirst(
    work,
    Effect.callback<never>((resume) => {
      const interrupt = () => resume(Effect.interrupt);
      if (request.signal.aborted) {
        interrupt();
        return;
      }
      request.signal.addEventListener("abort", interrupt);
      return Effect.sync(() => request.signal.removeEventListener("abort", interrupt));
    }),
  );
