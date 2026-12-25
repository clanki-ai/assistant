import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";

import { getAuth } from "#/lib/auth.ts";
import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import {
  getUserGoogleAccount,
  probeGoogleTokenHealth,
} from "#/lib/integrations/gmail/credentials.ts";
import { accountHasGmailScope } from "#/lib/integrations/gmail/scopes.ts";

export type GmailAuthState = {
  hasGoogleAccount: boolean;
  hasGmailScope: boolean;
  tokenHealthy: boolean;
  tokenError: string | null;
};

export const loadGmailAuth = createServerFn({ method: "GET" }).handler(
  async (): Promise<GmailAuthState> => {
    const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
    const userId = session?.user.id;

    if (!userId) {
      throw new Error("Unauthorized");
    }

    const [googleAccount, tokenHealth] = await Promise.all([
      getUserGoogleAccount(userId),
      probeGoogleTokenHealth(userId, getIntegrationSettings()),
    ]);

    return {
      hasGoogleAccount: Boolean(googleAccount),
      hasGmailScope: accountHasGmailScope(googleAccount?.scope),
      tokenHealthy: tokenHealth.ok,
      tokenError: tokenHealth.ok ? null : tokenHealth.message,
    };
  },
);
