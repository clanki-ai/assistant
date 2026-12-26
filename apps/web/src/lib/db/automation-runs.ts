import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import { automationRunsQueryOptions } from "#/lib/automations/api.ts";
import { ignoreApiError } from "#/lib/api/client.ts";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";
import { toRowSchema } from "./row-schema.ts";
import { automationRunRecordSchema } from "@clanki/contracts/automations/types";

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
      schema: toRowSchema(automationRunRecordSchema),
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
  await prefetchQuery(automationRunsQueryOptions(automationId)).catch(
    ignoreApiError("automation_not_found"),
  );
}
