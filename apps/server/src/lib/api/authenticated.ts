import * as Effect from "effect/Effect";

import { runApiHandler, type ApiErrorResponse } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { runEffect } from "#/lib/services.ts";
import { AppError } from "@clanki/contracts/errors";

class SignInRequired extends AppError {
  readonly _tag = "SignInRequired";

  constructor() {
    super("Sign in required", "unauthorized", 401);
  }
}

class DesktopAppOnly extends AppError {
  readonly _tag = "DesktopAppOnly";

  constructor() {
    super("Only the desktop app can do this", "forbidden", 403);
  }
}

// Both outcomes have their type, because a failure without `yield*` would be returned like a session.
export const requireSession = Effect.fnUntraced(function* (request: Request) {
  const found: Session | null = yield* getSessionFromRequest(request);
  const session: Session = found ?? (yield* Effect.fail(new SignInRequired()));
  return session;
});

export const requireDesktopSession = Effect.fnUntraced(function* (request: Request) {
  const session = yield* requireSession(request);
  const desktop: Session =
    session.kind === "desktop" ? session : yield* Effect.fail(new DesktopAppOnly());
  return desktop;
});

/** `runAuthenticatedApiEffect()` for a handler that is not moved to Effect yet. */
export async function runAuthenticatedApiHandler<Answer extends Response>(
  request: Request,
  fn: (userId: string, session: Session) => Promise<Answer>,
): Promise<Answer | ApiErrorResponse> {
  return runApiHandler(async () => {
    const session = await runEffect(requireSession(request));
    return fn(session.userId, session);
  });
}
