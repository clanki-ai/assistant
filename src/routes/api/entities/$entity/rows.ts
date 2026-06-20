import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess, parseApiBody, parseApiQuery, runApiHandler } from "#/lib/api/response.ts";
import { withRowWriteContextAsync } from "#/lib/automations/write-context.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { insertRows, listRowsFromQuery } from "#/lib/ontology/rows.ts";
import { insertRowsBodySchema, listRowsQuerySchema } from "#/lib/ontology/types.ts";

async function withOptionalApiWriteContext<T>(request: Request, fn: () => Promise<T>): Promise<T> {
  const session = await getSessionFromRequest(request);
  if (!session?.user.id) {
    return fn();
  }

  return withRowWriteContextAsync({ source: { type: "api", userId: session.user.id } }, fn);
}

export const Route = createFileRoute("/api/entities/$entity/rows")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runApiHandler(async () => {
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
        runApiHandler(async () => {
          const body = await parseApiBody(request, insertRowsBodySchema);
          const rows = await withOptionalApiWriteContext(request, () =>
            insertRows(params.entity, body.rows),
          );
          return apiSuccess(rows, 201);
        }),
    },
  },
});
