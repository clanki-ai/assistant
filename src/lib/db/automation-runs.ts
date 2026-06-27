import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  automationRunRecordSchema,
  automationRunsQueryOptions,
  automationRunsStaleTimeMs,
} from "#/lib/automations/api.ts";
import { getQueryClient } from "#/lib/query-client.ts";

const automationRunsCollections = new Map<
  number,
  ReturnType<typeof createAutomationRunsCollection>
>();

function createAutomationRunsCollection(automationId: number) {
  return createCollection(
    queryCollectionOptions({
      id: `automation-runs:${automationId}`,
      ...automationRunsQueryOptions(automationId),
      queryClient: getQueryClient(),
      staleTime: automationRunsStaleTimeMs,
      schema: automationRunRecordSchema,
      getKey: (item) => item.id,
    }),
  );
}

export function getAutomationRunsCollection(automationId: number) {
  let collection = automationRunsCollections.get(automationId);
  if (!collection) {
    collection = createAutomationRunsCollection(automationId);
    automationRunsCollections.set(automationId, collection);
  }
  return collection;
}

export async function prefetchAutomationRuns(automationId: number) {
  try {
    await getQueryClient().ensureQueryData(automationRunsQueryOptions(automationId));
  } catch {
    // The automation may not exist or be accessible; the page resolves this from
    // the automations collection and renders a not-found state.
  }
}
