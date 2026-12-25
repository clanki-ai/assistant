import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import {
  getUserGoogleAccount,
  probeGoogleTokenHealth,
} from "#/lib/integrations/gmail/credentials.ts";
import { accountHasGmailScope } from "#/lib/integrations/gmail/scopes.ts";
import type { GmailAuthState } from "#/lib/integrations/types.ts";

export const Route = createFileRoute("/api/integrations/gmail/auth")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const [googleAccount, tokenHealth] = await Promise.all([
            getUserGoogleAccount(userId),
            probeGoogleTokenHealth(userId, getIntegrationSettings()),
          ]);

          return apiSuccess<GmailAuthState>({
            hasGoogleAccount: Boolean(googleAccount),
            hasGmailScope: accountHasGmailScope(googleAccount?.scope),
            tokenHealthy: tokenHealth.ok,
            tokenError: tokenHealth.ok ? null : tokenHealth.message,
          });
        }),
    },
  },
});
