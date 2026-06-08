import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess } from "#/lib/api/response.ts";
import { requireAuthMiddleware } from "#/lib/auth/middleware.ts";
import { clearSessionCookie, readSessionToken } from "#/lib/auth/session-cookie.ts";
import { revokeSessionByToken } from "#/lib/auth/sessions.ts";

export const Route = createFileRoute("/api/auth/logout")({
  server: {
    middleware: [requireAuthMiddleware],
    handlers: {
      POST: async () => {
        const token = readSessionToken();
        if (token) {
          await revokeSessionByToken(token);
        }

        clearSessionCookie();
        return apiSuccess({ ok: true });
      },
    },
  },
});
