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
