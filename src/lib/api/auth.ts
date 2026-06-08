import { apiError } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";

export async function requireApiSession(request: Request) {
  const session = await getSessionFromRequest(request);

  if (!session) {
    return { session: null, error: apiError("unauthorized", "Sign in required", 401) };
  }

  return { session, error: null };
}
