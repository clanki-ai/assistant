import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  gmailAuthQueryKey,
  integrationTypeInfoSchema,
  integrationTypesQueryOptions,
  integrationTypesStaleTimeMs,
  integrationsQueryKey,
  integrationsQueryOptions,
  integrationsStaleTimeMs,
} from "#/lib/integrations/api.ts";
import { integrationRecordSchema } from "#/lib/integrations/types.ts";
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

export const integrationTypesCollection = createCollection(
  queryCollectionOptions({
    id: "integration-types",
    ...integrationTypesQueryOptions(),
    queryClient: getQueryClient(),
    staleTime: integrationTypesStaleTimeMs,
    schema: integrationTypeInfoSchema,
    getKey: (item) => item.type,
  }),
);

/** Re-fetch integration state after a mutation with server-side side effects. */
export async function refreshIntegrations() {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: integrationsQueryKey }),
    queryClient.invalidateQueries({ queryKey: gmailAuthQueryKey }),
  ]);
}
