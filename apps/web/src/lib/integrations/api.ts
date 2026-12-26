import { queryOptions } from "@tanstack/react-query";

import { apiRequest } from "#/lib/api/client.ts";
import { getQueryClient } from "#/lib/query-client.ts";

import { integrationsApi } from "@clanki/contracts/api/endpoints";

export const integrationsQueryOptions = queryOptions({
  queryKey: ["integrations"],
  queryFn: () => apiRequest(integrationsApi, "GET"),
});

/** Re-fetch integration state after a mutation with server-side side effects. */
export async function refreshIntegrations() {
  await getQueryClient().invalidateQueries({ queryKey: integrationsQueryOptions.queryKey });
}
