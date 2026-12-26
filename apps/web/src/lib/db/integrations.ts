import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  integrationsQueryKey,
  integrationsQueryOptions,
  integrationsStaleTimeMs,
} from "#/lib/integrations/api.ts";
import { integrationRecordSchema } from "@clanki/contracts/integrations/types";
import { getQueryClient } from "#/lib/query-client.ts";

export const integrationsCollection = createCollection(
  queryCollectionOptions({
    id: "integrations",
    ...integrationsQueryOptions(),
    queryClient: getQueryClient(),
    staleTime: integrationsStaleTimeMs,
    schema: integrationRecordSchema,
    getKey: (item) => item.id,
  }),
);

/** Re-fetch integration state after a mutation with server-side side effects. */
export async function refreshIntegrations() {
  await getQueryClient().invalidateQueries({ queryKey: integrationsQueryKey });
}
