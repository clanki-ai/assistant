import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  automationsQueryOptions,
  patchAutomation,
  removeAutomation,
} from "#/lib/automations/api.ts";
import {
  automationRecordSchema,
  updateAutomationSchema,
} from "@clanki/contracts/automations/types";
import { parseUnknown } from "@clanki/contracts/parse";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";
import { toRowSchema } from "./row-schema.ts";

export const automationCollection = createCollection(
  queryCollectionOptions({
    id: "automations",
    ...automationsQueryOptions(),
    queryClient: getQueryClient(),
    schema: toRowSchema(automationRecordSchema),
    getKey: (item) => item.id,
    onUpdate: async ({ transaction }) => {
      await Promise.all(
        transaction.mutations.map((mutation) => {
          const body = parseUnknown(
            updateAutomationSchema,
            mutation.changes,
            "Unexpected change of an automation",
          );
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
