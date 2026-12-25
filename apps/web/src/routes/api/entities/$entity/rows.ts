import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody, parseApiQuery } from "#/lib/api/response.ts";
import { withOptionalSessionRowWriteContext } from "#/lib/automations/write-context.ts";
import { insertRows, listRowsFromQuery } from "#/lib/ontology/rows.ts";
import { insertRowsBodySchema, listRowsQuerySchema } from "#/lib/ontology/types.ts";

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
        runAuthenticatedApiHandler(request, async () => {
          const body = await parseApiBody(request, insertRowsBodySchema);
          const rows = await withOptionalSessionRowWriteContext(request, "api", () =>
            insertRows(params.entity, body.rows),
          );
          return apiSuccess(rows, 201);
        }),
    },
  },
});
