import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";

import { getAuth } from "#/lib/auth.ts";

import { getUserGoogleAccount, probeGoogleTokenHealth } from "./gmail/credentials.ts";
import { accountHasGmailScope } from "./gmail/scopes.ts";
import { listIntegrations } from "./integrations.ts";
import { listIntegrationTypes } from "./registry.ts";
import type { IntegrationRecord } from "./types.ts";

type IntegrationsPageIntegration = Omit<IntegrationRecord, "config"> & {
  config: Record<string, string | number | boolean | null>;
};

function serializeIntegration(integration: IntegrationRecord): IntegrationsPageIntegration {
  const config: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(integration.config)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      config[key] = value;
    }
  }

  return {
    ...integration,
    config,
  };
}

export const loadIntegrationsPage = createServerFn({ method: "GET" }).handler(async () => {
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  const userId = session?.user.id;

  if (!userId) {
    throw new Error("Unauthorized");
  }

  const [integrations, types, googleAccount, tokenHealth] = await Promise.all([
    listIntegrations(userId),
    Promise.resolve(listIntegrationTypes()),
    getUserGoogleAccount(userId),
    probeGoogleTokenHealth(userId),
  ]);

  return {
    integrations: integrations.map(serializeIntegration),
    types,
    gmailAuth: {
      hasGoogleAccount: Boolean(googleAccount),
      hasGmailScope: accountHasGmailScope(googleAccount?.scope),
      tokenHealthy: tokenHealth.ok,
      tokenError: tokenHealth.ok ? null : tokenHealth.message,
    },
  };
});
