import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  automationsQueryOptions,
  automationsStaleTimeMs,
  patchAutomation,
  removeAutomation,
} from "#/lib/automations/api.ts";
import {
  automationRecordSchema,
  updateAutomationSchema,
} from "@clanki/contracts/automations/types";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";

export const automationCollection = createCollection(
  queryCollectionOptions({
    id: "automations",
    ...automationsQueryOptions(),
    queryClient: getQueryClient(),
    staleTime: automationsStaleTimeMs,
    schema: automationRecordSchema,
    getKey: (item) => item.id,
    onUpdate: async ({ transaction }) => {
      await Promise.all(
        transaction.mutations.map((mutation) => {
          const body = updateAutomationSchema.parse(mutation.changes);
          return patchAutomation(mutation.original.id, body);
        }),
      );
    },
    onDelete: async ({ transaction }) => {
      await Promise.all(
        transaction.mutations.map((mutation) => {
          const id = mutation.original.id;
          return removeAutomation(id);
        }),
      );
    },
  }),
);

export async function prefetchAutomations() {
  await prefetchQuery(automationsQueryOptions());
}
