import { apiError, handleApiError } from "#/lib/api/response.ts";
import { isProtectedApiPath } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";

import { findRoute, type ApiRoute } from "./route.ts";

async function refuseWithoutSession(request: Request): Promise<Response | null> {
  try {
    return (await getSessionFromRequest(request))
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

/**
 * Answers the requests of the API. Checks the session for every path that needs one, also when it
 * has no route. The answer is null when no route has the path and method.
 */
export function createApp(routes: ApiRoute[]) {
  return async (request: Request): Promise<Response | null> => {
    const { pathname } = new URL(request.url);
    const refusal = isProtectedApiPath(pathname) ? await refuseWithoutSession(request) : null;
    if (refusal) {
      return refusal;
    }

    const isHead = request.method === "HEAD";
    const found = findRoute(routes, pathname);
    const method = found?.route.methods.find((name) => name === (isHead ? "GET" : request.method));
    if (!found || !method) {
      return null;
    }
    const response = await found.route.handle(method, { request, params: found.params });
    return isHead ? withoutBody(response) : response;
  };
}
