import * as Effect from "effect/Effect";

import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";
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

class DesktopOrPhoneAppOnly extends AppError {
  readonly _tag = "DesktopOrPhoneAppOnly";

  constructor() {
    super("Only the desktop app and the phone app can do this", "forbidden", 403);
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

export const requireAppSession = Effect.fnUntraced(function* (request: Request) {
  const session = yield* requireSession(request);
  const app: Session =
    session.kind === "browser" ? yield* Effect.fail(new DesktopOrPhoneAppOnly()) : session;
  return app;
});
