import { createFileRoute } from "@tanstack/react-router";

import { requireApiSession } from "#/lib/api/auth.ts";
import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { insertRows, listRowsFromQuery } from "#/lib/ontology/rows.ts";
import { insertRowsBodySchema, listRowsQuerySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities/$entity/rows")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const url = new URL(request.url);
          const parsed = listRowsQuerySchema.safeParse({
            sort: url.searchParams.get("sort") ?? undefined,
            order: url.searchParams.get("order") ?? undefined,
            limit: url.searchParams.get("limit") ?? undefined,
          });

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid query parameters",
              400,
            );
          }

          const rows = await listRowsFromQuery(params.entity, url.searchParams, parsed.data);
          return apiSuccess(rows);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request, params }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const body = await parseJsonBody(request);
          const parsed = insertRowsBodySchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const rows = await insertRows(params.entity, parsed.data.rows);
          return apiSuccess(rows, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
