import { getSessionFromRequest } from "#/lib/auth-session.ts";

import { IntegrationError } from "./errors.ts";

export async function requireUserId(request: Request): Promise<string> {
  const session = await getSessionFromRequest(request);
  const userId = session?.user?.id;

  if (!userId) {
    throw new IntegrationError("Sign in required", "unauthorized", 401);
  }

  return userId;
}
