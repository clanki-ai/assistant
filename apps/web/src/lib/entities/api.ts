import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import { entityColumnSchema, rowValueSchema } from "@clanki/contracts/ontology/types";

export const entityRecordSchema = z.object({
  id: z.number(),
  name: z.string(),
  managedBy: z.string().nullable(),
  contractVersion: z.number().nullable(),
  createdAt: z.coerce.date(),
  columns: z.array(entityColumnSchema),
});

export const linkRecordSchema = z.object({
  id: z.number(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  linkName: z.string(),
  columnName: z.string(),
  createdAt: z.coerce.date(),
});

export const rowRecordSchema = z.object({ id: z.number() }).catchall(rowValueSchema);

export const entitiesStaleTimeMs = 30_000;
export const linksStaleTimeMs = 30_000;
export const rowsStaleTimeMs = 30_000;

/** Matches the row cap used by the entity detail list and shared by the row collection. */
export const rowsListLimit = 100;

export const entitiesQueryKey = ["entities"] as const;
export const linksQueryKey = ["links"] as const;

export function rowsQueryKey(entity: string) {
  return ["rows", entity] as const;
}

export function entitiesQueryOptions() {
  return {
    queryKey: entitiesQueryKey,
    queryFn: fetchEntities,
    staleTime: entitiesStaleTimeMs,
  };
}

export function fetchEntities() {
  return apiRequest("/api/entities", z.array(entityRecordSchema));
}

export function linksQueryOptions() {
  return {
    queryKey: linksQueryKey,
    queryFn: fetchLinks,
    staleTime: linksStaleTimeMs,
  };
}

export function fetchLinks() {
  return apiRequest("/api/links", z.array(linkRecordSchema));
}

export function rowsQueryOptions(entity: string) {
  return {
    queryKey: rowsQueryKey(entity),
    queryFn: () => fetchRows(entity),
    staleTime: rowsStaleTimeMs,
  };
}

export function fetchRows(entity: string) {
  const params = new URLSearchParams({
    sort: "id",
    order: "desc",
    limit: String(rowsListLimit),
  });
  return apiRequest(
    `/api/entities/${encodeURIComponent(entity)}/rows?${params.toString()}`,
    z.array(rowRecordSchema),
  );
}
