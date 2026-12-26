import { defineRoute } from "#/api/route.ts";
import { rowsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { insertRows, listRowsFromQuery } from "@clanki/ontology/rows";
import { withRowWriteContextAsync } from "@clanki/ontology/write-context";

export const rowsRoute = defineRoute(rowsApi, {
  GET: async ({ request, params, readQuery }) =>
    runAuthenticatedApiHandler(request, async () => {
      const { searchParams } = new URL(request.url);
      return apiSuccess(await listRowsFromQuery(params.entity, searchParams, readQuery()));
    }),
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const body = await readBody();
      const rows = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
        insertRows(params.entity, body.rows),
      );
      return apiSuccess(rows, 201);
    }),
});
