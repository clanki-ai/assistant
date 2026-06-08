import { getAuth } from "#/lib/auth.ts";

export async function getSessionFromRequest(request: Request) {
  return getAuth().api.getSession({ headers: request.headers });
}
