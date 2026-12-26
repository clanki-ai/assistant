import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import { getQueryClient } from "#/lib/query-client.ts";

import { integrationRecordSchema } from "@clanki/contracts/integrations/types";

export const integrationsQueryOptions = queryOptions({
  queryKey: ["integrations"],
  queryFn: () => apiRequest("/api/integrations", z.array(integrationRecordSchema)),
});

/** Re-fetch integration state after a mutation with server-side side effects. */
export async function refreshIntegrations() {
  await getQueryClient().invalidateQueries({ queryKey: integrationsQueryOptions.queryKey });
}

export function gmailNoticeQueryOptions() {
  return queryOptions({
    queryKey: ["gmail-notice"],
    queryFn: () => apiRequest("/api/integrations/gmail-notice", z.boolean()),
    staleTime: Infinity,
  });
}
