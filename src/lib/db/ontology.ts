import { createCollection } from "@tanstack/db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";

import {
  entitiesQueryOptions,
  entitiesStaleTimeMs,
  entityRecordSchema,
  linkRecordSchema,
  linksQueryOptions,
  linksStaleTimeMs,
  rowQueryOptions,
  rowRecordSchema,
  rowsQueryOptions,
  rowsStaleTimeMs,
} from "#/lib/entities/api.ts";
import { getQueryClient, prefetchQuery } from "#/lib/query-client.ts";

export const entitiesCollection = createCollection(
  queryCollectionOptions({
    id: "entities",
    ...entitiesQueryOptions(),
    queryClient: getQueryClient(),
    staleTime: entitiesStaleTimeMs,
    schema: entityRecordSchema,
    getKey: (item) => item.id,
  }),
);

export const linksCollection = createCollection(
  queryCollectionOptions({
    id: "links",
    ...linksQueryOptions(),
    queryClient: getQueryClient(),
    staleTime: linksStaleTimeMs,
    schema: linkRecordSchema,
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
      staleTime: rowsStaleTimeMs,
      schema: rowRecordSchema,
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
  await prefetchQuery(rowsQueryOptions(entity));
}

export async function prefetchRow(entity: string, rowId: number) {
  await prefetchQuery(rowQueryOptions(entity, rowId));
}
