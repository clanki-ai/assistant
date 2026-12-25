import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { apiError } from "#/lib/api/response.ts";
import { isProtectedApiPath, PUBLIC_SERVER_FN_NAMES } from "#/lib/auth-policy.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";

export { isProtectedApiPath, PUBLIC_SERVER_FN_NAMES } from "#/lib/auth-policy.ts";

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

export const authFunctionMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    const requiresAuth = !PUBLIC_SERVER_FN_NAMES.has(serverFnMeta.name);
    const session = requiresAuth ? await getSessionFromRequest(getRequest()) : null;

    if (requiresAuth && !session) {
      throw new Error("Unauthorized");
    }

    return next({ context: { session } });
  },
);
