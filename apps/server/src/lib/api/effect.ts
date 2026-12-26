import type * as Effect from "effect/Effect";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import type { ApiErrorResponse } from "#/lib/api/response.ts";
import { runEffect, type Services } from "#/lib/services.ts";
import type { AppError } from "@clanki/contracts/errors";

/** Not a plain `AppError`: in a union it hides the other errors, so that `catchTag()` cannot find them. */
type TaggedAppError = AppError & { readonly _tag: string };

/**
 * `runAuthenticatedApiHandler()` for a handler in Effect. Its typed errors have the status and the code
 * of the response. A request goes on when its sender leaves.
 */
export async function runAuthenticatedApiEffect<Answer extends Response, E extends TaggedAppError>(
  request: Request,
  handler: (userId: string) => Effect.Effect<Answer, E, Services>,
): Promise<Answer | ApiErrorResponse> {
  return runAuthenticatedApiHandler(request, (userId) => runEffect(handler(userId)));
}
