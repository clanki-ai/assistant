import { createFileRoute } from "@tanstack/react-router";

import { buildGoogleAuthUrl, createPkcePair } from "#/lib/auth/google.ts";
import { createOAuthState, createSignedOAuthState } from "#/lib/auth/oauth-state.ts";
import { clearOAuthCookie, setOAuthCookie } from "#/lib/auth/session-cookie.ts";
import { apiError } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/auth/google")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const redirect =
            url.searchParams.get("redirect")?.startsWith("/") &&
            !url.searchParams.get("redirect")?.startsWith("//")
              ? url.searchParams.get("redirect")!
              : "/";

          const state = createOAuthState();
          const { verifier, challenge } = await createPkcePair();
          const signed = await createSignedOAuthState(state, verifier, redirect);

          clearOAuthCookie();
          setOAuthCookie(signed);

          const authUrl = await buildGoogleAuthUrl(state, challenge);
          return Response.redirect(authUrl, 302);
        } catch (error) {
          console.error(error);
          return apiError(
            "auth_config_error",
            error instanceof Error ? error.message : "Auth is not configured.",
            500,
          );
        }
      },
    },
  },
});
