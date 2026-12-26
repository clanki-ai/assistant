import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import { integrationRecordSchema } from "./types.ts";

export const integrationsStaleTimeMs = 30_000;

export const integrationsQueryKey = ["integrations"] as const;

export function integrationsQueryOptions() {
  return {
    queryKey: integrationsQueryKey,
    queryFn: () => apiRequest("/api/integrations", z.array(integrationRecordSchema)),
    staleTime: integrationsStaleTimeMs,
  };
}
