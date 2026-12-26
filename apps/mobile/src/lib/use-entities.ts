import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent } from "react";

import { loadEntities, loadLinks, loadRow, loadRows, ROWS_PER_PAGE } from "#/lib/api/entities.ts";
import { useConnection } from "#/lib/connection.ts";
import { getListColumns } from "#/lib/row-display.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";

// Nothing stays in memory once no screen shows it.

/** Higher than every ID, so that the first page starts with the newest row. */
const NEWEST = Number.MAX_SAFE_INTEGER;

/** Leaves the connected screens when an error says that the server ended the session. */
function useEndOn(error: Error | null) {
  const onSessionEnd = useEffectEvent(useSessionEnd());
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the server can have ended the session
  useEffect(() => onSessionEnd(error), [error]);
}

export function useEntities() {
  const session = useConnection();
  const query = useQuery({
    queryKey: ["entities"],
    queryFn: ({ signal }) => loadEntities(session, signal),
    // Loads them again when the user comes back to a screen, which stayed as it was.
    enabled: useIsFocused(),
    gcTime: 0,
  });
  useEndOn(query.error);
  return query;
}

/** The rows of an entity, page by page. Needs the entity, to know what to ask for. */
export function useRows(name: string) {
  const session = useConnection();
  const entities = useEntities();
  const entity = entities.data?.find((candidate) => candidate.name === name);
  const columns = entity && getListColumns(entity.columns);
  const shown =
    columns && [columns.title, ...columns.details].filter((column) => column !== undefined);
  const rows = useInfiniteQuery({
    queryKey: ["rows", name, shown],
    queryFn: ({ pageParam, signal }) =>
      loadRows(session, { entity: name, columns: shown ?? [], beforeId: pageParam }, signal),
    initialPageParam: NEWEST,
    getNextPageParam: (page) => (page.length < ROWS_PER_PAGE ? null : page.at(-1)?.id),
    enabled: entity !== undefined,
    gcTime: 0,
  });
  useEndOn(rows.error);
  return { entities, columns, rows };
}

export function useRow(name: string, rowId: string) {
  const session = useConnection();
  const row = useQuery({
    queryKey: ["row", name, rowId],
    queryFn: ({ signal }) => loadRow(session, { entity: name, rowId }, signal),
    gcTime: 0,
  });
  const links = useQuery({
    queryKey: ["links"],
    queryFn: ({ signal }) => loadLinks(session, signal),
    gcTime: 0,
  });
  useEndOn(row.error ?? links.error);
  return { row, links };
}
