import { apiRequest } from "#/lib/api/client.ts";
import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";

const entitiesStaleTimeMs = 30_000;
const linksStaleTimeMs = 30_000;
const rowsStaleTimeMs = 30_000;

/** Matches the row cap used by the entity detail list and shared by the row collection. */
const rowsListLimit = 100;

// Each fetch copies its list, because TanStack DB takes only arrays that may change.

const entitiesQueryKey = ["entities"] as const;
const linksQueryKey = ["links"] as const;

function rowsQueryKey(entity: string) {
  return ["rows", entity] as const;
}

export function entitiesQueryOptions() {
  return {
    queryKey: entitiesQueryKey,
    queryFn: fetchEntities,
    staleTime: entitiesStaleTimeMs,
  };
}

async function fetchEntities() {
  return [...(await apiRequest(entitiesApi, "GET"))];
}

export function linksQueryOptions() {
  return {
    queryKey: linksQueryKey,
    queryFn: fetchLinks,
    staleTime: linksStaleTimeMs,
  };
}

async function fetchLinks() {
  return [...(await apiRequest(linksApi, "GET"))];
}

export function rowsQueryOptions(entity: string) {
  return {
    queryKey: rowsQueryKey(entity),
    queryFn: () => fetchRows(entity),
    staleTime: rowsStaleTimeMs,
  };
}

async function fetchRows(entity: string) {
  const rows = await apiRequest(rowsApi, "GET", {
    params: { entity },
    query: { sort: "id", order: "desc", limit: String(rowsListLimit) },
  });
  return [...rows];
}
