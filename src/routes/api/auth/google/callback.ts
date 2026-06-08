import { createFileRoute } from "@tanstack/react-router";

import { getAuthOrigin } from "#/lib/auth/config.ts";
import { exchangeGoogleCode, fetchGoogleProfile } from "#/lib/auth/google.ts";
import { createHandoff } from "#/lib/auth/handoffs.ts";
import { parseSignedOAuthState } from "#/lib/auth/oauth-state.ts";
import { clearOAuthCookie, readOAuthCookie, setSessionCookie } from "#/lib/auth/session-cookie.ts";
import { createSession, revokeAllSessionsForUser } from "#/lib/auth/sessions.ts";
import { upsertGoogleUser } from "#/lib/auth/users.ts";

function sanitizeRedirect(url: string | null) {
  if (!url || !url.startsWith("/") || url.startsWith("//")) {
    return "/";
  }
  return url;
}

export const Route = createFileRoute("/api/auth/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const authOrigin = getAuthOrigin();
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");

        const fail = (message: string, origin = authOrigin) =>
          Response.redirect(`${origin}/login?error=${encodeURIComponent(message)}`, 302);

        if (!code || !state) {
          return fail("Missing OAuth response.");
        }

        const signed = readOAuthCookie();
        if (!signed) {
          return fail("OAuth session expired. Try signing in again.");
        }

        const oauthState = await parseSignedOAuthState(signed);
        clearOAuthCookie();

        if (!oauthState || oauthState.state !== state) {
          return fail("Invalid OAuth state.");
        }

        try {
          const token = await exchangeGoogleCode(code, oauthState.verifier);
          const profile = await fetchGoogleProfile(token.access_token);
          const user = await upsertGoogleUser(profile);
          const redirectTarget = sanitizeRedirect(oauthState.redirect);
          const returnOrigin = oauthState.returnOrigin;

          if (returnOrigin !== authOrigin) {
            const handoffToken = await createHandoff(user.id);
            const handoffUrl = new URL(`${returnOrigin}/api/auth/handoff`);
            handoffUrl.searchParams.set("token", handoffToken);
            handoffUrl.searchParams.set("redirect", redirectTarget);
            return Response.redirect(handoffUrl.toString(), 302);
          }

          await revokeAllSessionsForUser(user.id);
          const sessionToken = await createSession(user.id);
          setSessionCookie(sessionToken);

          return Response.redirect(`${authOrigin}${redirectTarget}`, 302);
        } catch (error) {
          console.error(error);
          return fail("Google sign-in failed. Try again.", oauthState.returnOrigin);
        }
      },
    },
  },
});
