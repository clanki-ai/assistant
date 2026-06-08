import { createFileRoute } from "@tanstack/react-router";

import { exchangeGoogleCode, fetchGoogleProfile } from "#/lib/auth/google.ts";
import { parseSignedOAuthState } from "#/lib/auth/oauth-state.ts";
import { clearOAuthCookie, readOAuthCookie, setSessionCookie } from "#/lib/auth/session-cookie.ts";
import { createSession, revokeAllSessionsForUser } from "#/lib/auth/sessions.ts";
import { upsertGoogleUser } from "#/lib/auth/users.ts";
import { getAuthEnv } from "#/lib/auth/config.ts";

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
        const { appOrigin } = getAuthEnv();
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");

        const fail = (message: string) =>
          Response.redirect(`${appOrigin}/login?error=${encodeURIComponent(message)}`, 302);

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

          await revokeAllSessionsForUser(user.id);
          const sessionToken = await createSession(user.id);
          setSessionCookie(sessionToken);

          const redirectTarget = sanitizeRedirect(oauthState.redirect);
          return Response.redirect(`${appOrigin}${redirectTarget}`, 302);
        } catch (error) {
          console.error(error);
          return fail("Google sign-in failed. Try again.");
        }
      },
    },
  },
});
