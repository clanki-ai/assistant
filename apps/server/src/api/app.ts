import { apiError, handleApiError } from "#/lib/api/response.ts";
import { getAccess, isApiPath, isProtectedApiRequest } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { runEffect } from "#/lib/services.ts";

import { findRoute, type ApiRoute } from "./route.ts";

async function refuseWithoutSession(
  request: Request,
  allowsGuests: boolean,
): Promise<Response | null> {
  try {
    const session: Session | null = await runEffect(getSessionFromRequest(request));
    return session && (session.guest === null || allowsGuests)
      ? null
      : apiError("unauthorized", "Sign in required", 401);
  } catch (error) {
    return handleApiError(error);
  }
}

async function withoutBody(response: Response): Promise<Response> {
  // Ends what still writes to it.
  await response.body?.cancel();
  const { status, statusText, headers } = response;
  return new Response(null, { status, statusText, headers });
}

/** Checks the session also for a path without a route. Null when the path is not of the API. */
export function createApp(routes: ApiRoute[]) {
  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url);
    if (!isApiPath(pathname)) {
      return null;
    }
    const found = findRoute(routes, pathname);
    const isHead = request.method === "HEAD";
    const method = found?.route.methods.find((name) => name === (isHead ? "GET" : request.method));
    if (isProtectedApiRequest(request)) {
      const allowsGuests =
        found && method ? getAccess(method, found.route.path) === "guest" : false;
      const refusal = await refuseWithoutSession(request, allowsGuests);
      if (refusal) {
        return refusal;
      }
    }

    if (!found) {
      return apiError("not_found", "The API has no such address", 404);
    }
    if (!method) {
      const response = apiError("method_not_allowed", "This address has no such method", 405);
      response.headers.set(
        "allow",
        found.route.methods.flatMap((name) => (name === "GET" ? ["GET", "HEAD"] : name)).join(", "),
      );
      return response;
    }
    const response = await found.route.handle(method, { request, params: found.params });
    return isHead ? withoutBody(response) : response;
  };
}
