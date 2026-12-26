import { apiRequest } from "#/lib/api/client.ts";
import type { Session } from "#/lib/session.ts";
import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";

// Everything that the app asks the server about entities. It only reads them.

export const ROWS_PER_PAGE = 50;

export const loadEntities = (session: Session, signal: AbortSignal) =>
  apiRequest(session, entitiesApi, "GET", { signal });

export const loadLinks = (session: Session, signal: AbortSignal) =>
  apiRequest(session, linksApi, "GET", { signal });

type RowsPage = {
  entity: string;
  /** Only what a list shows, because a row can hold a whole mail. */
  columns: readonly string[];
  beforeId: number;
};

/** One page of the rows of an entity, with the newest first. */
export const loadRows = (
  session: Session,
  { entity, columns, beforeId }: RowsPage,
  signal: AbortSignal,
) =>
  apiRequest(session, rowsApi, "GET", {
    params: { entity },
    query: {
      columns: ["id", ...columns].join(","),
      order: "desc",
      limit: String(ROWS_PER_PAGE),
      beforeId: String(beforeId),
    },
    signal,
  });

/** All values of one row. Null when there is no such row. */
export async function loadRow(
  session: Session,
  { entity, rowId }: { entity: string; rowId: string },
  signal: AbortSignal,
) {
  const rows = await apiRequest(session, rowsApi, "GET", {
    params: { entity },
    query: { id: rowId },
    signal,
  });
  return rows.at(0) ?? null;
}
