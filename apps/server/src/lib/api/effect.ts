import * as Effect from "effect/Effect";

import {
  requireAppSession,
  requireDesktopSession,
  requireSession,
} from "#/lib/api/authenticated.ts";
import { handleApiError, type ApiErrorResponse } from "#/lib/api/response.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { runEffect, type Services } from "#/lib/services.ts";
import type { AppError } from "@clanki/contracts/errors";

/** Not a plain `AppError`: in a union it hides the other errors, so that `catchTag()` cannot find them. */
type TaggedAppError = AppError & { readonly _tag: string };

/** Goes on when the sender leaves, and when the server stops only if it is `uninterruptible`. */
export async function runApiEffect<Answer extends Response, E extends TaggedAppError>(
  effect: Effect.Effect<Answer, E, Services>,
  options?: { uninterruptible: boolean },
): Promise<Answer | ApiErrorResponse> {
  try {
    return await runEffect(effect, options);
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

type Handler<Answer, E> = (userId: string, session: Session) => Effect.Effect<Answer, E, Services>;

/** Checks the session itself, so a gap in the request middleware does not expose data. */
export async function runAuthenticatedApiEffect<Answer extends Response, E extends TaggedAppError>(
  request: Request,
  handler: Handler<Answer, E>,
): Promise<Answer | ApiErrorResponse> {
  return runApiEffect(
    Effect.flatMap(requireSession(request), (session) => handler(session.userId, session)),
  );
}

export async function runDesktopApiEffect<Answer extends Response, E extends TaggedAppError>(
  request: Request,
  handler: Handler<Answer, E>,
): Promise<Answer | ApiErrorResponse> {
  return runApiEffect(
    Effect.flatMap(requireDesktopSession(request), (session) => handler(session.userId, session)),
  );
}

/** For the desktop app and the phone app. */
export async function runAppApiEffect<Answer extends Response, E extends TaggedAppError>(
  request: Request,
  handler: Handler<Answer, E>,
): Promise<Answer | ApiErrorResponse> {
  return runApiEffect(
    Effect.flatMap(requireAppSession(request), (session) => handler(session.userId, session)),
  );
}
