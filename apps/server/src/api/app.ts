import { API_VERSION, API_VERSION_HEADER } from "@clanki/contracts/api/schemas";
import { apiError, handleApiError } from "#/lib/api/response.ts";
import { isApiPath, isProtectedApiRequest } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { runEffect } from "#/lib/services.ts";

import { findRoute, type ApiRoute } from "./route.ts";

async function refuseWithoutSession(request: Request): Promise<Response | null> {
  try {
    const session: Session | null = await runEffect(getSessionFromRequest(request));
    return session ? null : apiError("unauthorized", "Sign in required", 401);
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
  const answer = async (request: Request, pathname: string): Promise<Response> => {
    const refusal = isProtectedApiRequest(request) ? await refuseWithoutSession(request) : null;
    if (refusal) {
      return refusal;
    }

    const found = findRoute(routes, pathname);
    if (!found) {
      return apiError("not_found", "The API has no such address", 404);
    }
    const { methods } = found.route;
    const isHead = request.method === "HEAD";
    const method = methods.find((name) => name === (isHead ? "GET" : request.method));
    if (!method) {
      const response = apiError("method_not_allowed", "This address has no such method", 405);
      response.headers.set(
        "allow",
        methods.flatMap((name) => (name === "GET" ? ["GET", "HEAD"] : name)).join(", "),
      );
      return response;
    }
    const response = await found.route.handle(method, { request, params: found.params });
    return isHead ? withoutBody(response) : response;
  };

  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url);
    if (!isApiPath(pathname)) {
      return null;
    }
    const response = await answer(request, pathname);
    response.headers.set(API_VERSION_HEADER, String(API_VERSION));
    return response;
  };
}
