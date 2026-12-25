import { createMiddleware } from "@tanstack/react-start";

import { apiError } from "#/lib/api/response.ts";
import { isProtectedApiPath } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";

export const apiAuthRequestMiddleware = createMiddleware().server(
  async ({ next, request, pathname }) => {
    if (!isProtectedApiPath(pathname)) {
      return next();
    }

    const session = await getSessionFromRequest(request);
    if (!session) {
      return apiError("unauthorized", "Sign in required", 401);
    }

    return next({ context: { session } });
  },
);
