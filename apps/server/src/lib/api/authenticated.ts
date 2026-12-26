import { runApiHandler, type ApiErrorResponse } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { AppError } from "@clanki/contracts/errors";

export async function requireSession(request: Request): Promise<Session> {
  const session = await getSessionFromRequest(request);
  if (!session) {
    throw new AppError("Sign in required", "unauthorized", 401);
  }

  return session;
}

export async function requireUserId(request: Request): Promise<string> {
  return (await requireSession(request)).userId;
}

/** Checks the session itself, so a gap in the request middleware does not expose data. */
export async function runAuthenticatedApiHandler<Answer extends Response>(
  request: Request,
  fn: (userId: string) => Promise<Answer>,
): Promise<Answer | ApiErrorResponse> {
  return runApiHandler(async () => fn(await requireUserId(request)));
}

/** Refuses every session but that of the desktop app, on the computer that runs Clanki. */
export async function runDesktopApiHandler<Answer extends Response>(
  request: Request,
  fn: () => Promise<Answer>,
): Promise<Answer | ApiErrorResponse> {
  return runApiHandler(async () => {
    if ((await requireSession(request)).kind !== "desktop") {
      throw new AppError("Only the desktop app can do this", "forbidden", 403);
    }
    return fn();
  });
}
