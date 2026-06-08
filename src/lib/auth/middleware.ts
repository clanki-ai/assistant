import { createMiddleware } from "@tanstack/react-start";

import { readSessionToken } from "#/lib/auth/session-cookie.ts";
import { getSessionByToken } from "#/lib/auth/sessions.ts";

import type { AuthSession } from "#/lib/auth/types.ts";

async function loadAuthSession() {
  const token = readSessionToken();
  if (!token) return null;
  return getSessionByToken(token);
}

export const requireAuthMiddleware = createMiddleware().server(async ({ next }) => {
  const auth = await loadAuthSession();
  if (!auth) {
    return new Response(
      JSON.stringify({
        error: {
          code: "unauthorized",
          message: "Authentication required.",
        },
      }),
      {
        status: 401,
        headers: {
          "content-type": "application/json",
        },
      },
    );
  }

  return next({
    context: {
      auth,
    },
  });
});

export const requireAuthFnMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const auth = await loadAuthSession();
    if (!auth) {
      throw new Error("Unauthorized");
    }

    return next({
      context: {
        auth,
      },
    });
  },
);

export type AuthMiddlewareContext = {
  auth: AuthSession;
};
