import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import { gmailAuthStateSchema, integrationRecordSchema, integrationTypeSchema } from "./types.ts";

export const integrationTypeInfoSchema = z.object({
  type: integrationTypeSchema,
  displayName: z.string(),
  description: z.string(),
  requiresAuth: z.boolean(),
  contractVersion: z.number(),
});

export const integrationsStaleTimeMs = 30_000;
export const integrationTypesStaleTimeMs = 5 * 60_000;
export const gmailAuthStaleTimeMs = 30_000;

export const integrationsQueryKey = ["integrations"] as const;
export const integrationTypesQueryKey = ["integration-types"] as const;
export const gmailAuthQueryKey = ["gmail-auth"] as const;

export function integrationsQueryOptions() {
  return {
    queryKey: integrationsQueryKey,
    queryFn: fetchIntegrations,
    staleTime: integrationsStaleTimeMs,
  };
}

export function fetchIntegrations() {
  return apiRequest("/api/integrations", z.array(integrationRecordSchema));
}

export function integrationTypesQueryOptions() {
  return {
    queryKey: integrationTypesQueryKey,
    queryFn: fetchIntegrationTypes,
    staleTime: integrationTypesStaleTimeMs,
  };
}

export function fetchIntegrationTypes() {
  return apiRequest("/api/integrations/types", z.array(integrationTypeInfoSchema));
}

export function gmailAuthQueryOptions() {
  return {
    queryKey: gmailAuthQueryKey,
    queryFn: fetchGmailAuth,
    staleTime: gmailAuthStaleTimeMs,
  };
}

export function fetchGmailAuth() {
  return apiRequest("/api/integrations/gmail/auth", gmailAuthStateSchema);
}
