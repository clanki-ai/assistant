import { createMiddleware } from "@tanstack/react-start";

import { apiError, handleApiError } from "#/lib/api/response.ts";
import { isProtectedApiPath } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import type { Session } from "#/lib/auth/sessions.ts";

export const apiAuthRequestMiddleware = createMiddleware().server(
  async ({ next, request, pathname }) => {
    if (!isProtectedApiPath(pathname)) {
      return next();
    }

    let session: Session | null;
    try {
      session = await getSessionFromRequest(request);
    } catch (error) {
      return handleApiError(error);
    }
    if (!session) {
      return apiError("unauthorized", "Sign in required", 401);
    }

    return next({ context: { session } });
  },
);
