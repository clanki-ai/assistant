import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  gmailAuthQueryKey,
  gmailAuthQueryOptions,
  integrationTypeInfoSchema,
  integrationTypesQueryOptions,
  integrationTypesStaleTimeMs,
  integrationsQueryKey,
  integrationsQueryOptions,
  integrationsStaleTimeMs,
} from "#/lib/integrations/api.ts";
import { integrationRecordSchema } from "#/lib/integrations/types.ts";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";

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

export async function prefetchIntegrations() {
  await prefetchQuery(integrationsQueryOptions());
}

export async function prefetchIntegrationTypes() {
  await prefetchQuery(integrationTypesQueryOptions());
}

export async function prefetchGmailAuth() {
  await prefetchQuery(gmailAuthQueryOptions());
}

/** Re-fetch integration state after a mutation with server-side side effects. */
export async function refreshIntegrations() {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: integrationsQueryKey }),
    queryClient.invalidateQueries({ queryKey: gmailAuthQueryKey }),
  ]);
}
