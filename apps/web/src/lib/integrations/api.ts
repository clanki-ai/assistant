import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import { integrationRecordSchema } from "@clanki/contracts/integrations/types";

export const integrationsStaleTimeMs = 30_000;

export const integrationsQueryKey = ["integrations"] as const;

export function integrationsQueryOptions() {
  return {
    queryKey: integrationsQueryKey,
    queryFn: () => apiRequest("/api/integrations", z.array(integrationRecordSchema)),
    staleTime: integrationsStaleTimeMs,
  };
}

export function gmailNoticeQueryOptions() {
  return queryOptions({
    queryKey: ["gmail-notice"],
    queryFn: () => apiRequest("/api/integrations/gmail-notice", z.boolean()),
    staleTime: Infinity,
  });
}
