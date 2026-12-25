import { runApiHandler } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { AppError } from "#/lib/errors.ts";

export async function requireUserId(request: Request): Promise<string> {
  const session = await getSessionFromRequest(request);
  const userId = session?.user.id;

  if (!userId) {
    throw new AppError("Sign in required", "unauthorized", 401);
  }

  return userId;
}

/** Checks the session itself, so a gap in the request middleware does not expose data. */
export async function runAuthenticatedApiHandler(
  request: Request,
  fn: (userId: string) => Promise<Response>,
): Promise<Response> {
  return runApiHandler(async () => {
    return fn(await requireUserId(request));
  });
}
