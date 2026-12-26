import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import { entitiesQueryOptions, linksQueryOptions, rowsQueryOptions } from "#/lib/entities/api.ts";
import { ignoreApiError } from "#/lib/api/client.ts";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";
import { toRowSchema } from "./row-schema.ts";
import {
  entityRecordSchema,
  linkRecordSchema,
  rowRecordSchema,
} from "@clanki/contracts/ontology/types";

export const entitiesCollection = createCollection(
  queryCollectionOptions({
    id: "entities",
    ...entitiesQueryOptions(),
    queryClient: getQueryClient(),
    schema: toRowSchema(entityRecordSchema),
    getKey: (item) => item.id,
  }),
);

export const linksCollection = createCollection(
  queryCollectionOptions({
    id: "links",
    ...linksQueryOptions(),
    queryClient: getQueryClient(),
    schema: toRowSchema(linkRecordSchema),
    getKey: (item) => item.id,
  }),
);

const rowsCollections = new Map<string, ReturnType<typeof createRowsCollection>>();

function createRowsCollection(entity: string) {
  return createCollection(
    queryCollectionOptions({
      id: `rows:${entity}`,
      ...rowsQueryOptions(entity),
      queryClient: getQueryClient(),
      schema: toRowSchema(rowRecordSchema),
      getKey: (item) => item.id,
    }),
  );
}

export function getRowsCollection(entity: string) {
  let collection = rowsCollections.get(entity);
  if (!collection) {
    collection = createRowsCollection(entity);
    rowsCollections.set(entity, collection);
  }
  return collection;
}

export async function prefetchEntities() {
  await prefetchQuery(entitiesQueryOptions());
}

export async function prefetchLinks() {
  await prefetchQuery(linksQueryOptions());
}

export async function prefetchRows(entity: string) {
  await prefetchQuery(rowsQueryOptions(entity)).catch(ignoreApiError("entity_not_found"));
}
