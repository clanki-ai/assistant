import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { insertRow } from "#/lib/ontology/rows.ts";
import { insertRowBodySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities/$entity/rows")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const body = await request.json();
          const parsed = insertRowBodySchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const row = await insertRow(params.entity, parsed.data.values);
          return apiSuccess(row, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
