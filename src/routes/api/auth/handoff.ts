import { createFileRoute } from "@tanstack/react-router";

import { consumeHandoff } from "#/lib/auth/handoffs.ts";
import { setSessionCookie } from "#/lib/auth/session-cookie.ts";
import { createSession, revokeAllSessionsForUser } from "#/lib/auth/sessions.ts";

function sanitizeRedirect(url: string | null) {
  if (!url || !url.startsWith("/") || url.startsWith("//")) {
    return "/";
  }
  return url;
}

export const Route = createFileRoute("/api/auth/handoff")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const token = url.searchParams.get("token");
        const redirect = sanitizeRedirect(url.searchParams.get("redirect"));
        const requestOrigin = url.origin;

        const fail = (message: string) =>
          Response.redirect(`${requestOrigin}/login?error=${encodeURIComponent(message)}`, 302);

        if (!token) {
          return fail("Missing sign-in handoff token.");
        }

        try {
          const userId = await consumeHandoff(token);
          if (!userId) {
            return fail("Sign-in handoff expired. Try again from the preview site.");
          }

          await revokeAllSessionsForUser(userId);
          const sessionToken = await createSession(userId);
          setSessionCookie(sessionToken);

          return Response.redirect(`${requestOrigin}${redirect}`, 302);
        } catch (error) {
          console.error(error);
          return fail("Sign-in handoff failed. Try again.");
        }
      },
    },
  },
});
