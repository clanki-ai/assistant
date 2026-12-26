import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody, parseApiQuery } from "#/lib/api/response.ts";
import { insertRows, listRowsFromQuery } from "#/lib/ontology/rows.ts";
import { insertRowsBodySchema, listRowsQuerySchema } from "@clanki/contracts/ontology/types";
import { withRowWriteContextAsync } from "#/lib/ontology/write-context.ts";

export const Route = createFileRoute("/api/entities/$entity/rows")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          const url = new URL(request.url);
          const query = parseApiQuery(listRowsQuerySchema, {
            sort: url.searchParams.get("sort") ?? undefined,
            order: url.searchParams.get("order") ?? undefined,
            limit: url.searchParams.get("limit") ?? undefined,
          });
          const rows = await listRowsFromQuery(params.entity, url.searchParams, query);
          return apiSuccess(rows);
        }),
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const body = await parseApiBody(request, insertRowsBodySchema);
          const rows = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
            insertRows(params.entity, body.rows),
          );
          return apiSuccess(rows, 201);
        }),
    },
  },
});
