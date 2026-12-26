import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";

import { defineQuery } from "../cache.ts";
import { request } from "../request.ts";

export const entitiesQuery = defineQuery(() => ({ load: request(entitiesApi, "GET") }));

/** The links between all entities. */
export const linksQuery = defineQuery(() => ({ load: request(linksApi, "GET") }));

/** The newest rows, the newest first. */
export const rowsQuery = defineQuery((entity: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { sort: "id", order: "desc", limit: "100" },
  }),
}));
