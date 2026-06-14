import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "#/lib/ontology/rows.ts";
import { updateRowBodySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities/$entity/rows/$rowId")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const rowId = Number(params.rowId);
          if (!Number.isInteger(rowId) || rowId <= 0) {
            return apiError("validation_error", "Invalid row id", 400);
          }

          const body = await parseJsonBody(request);
          const parsed = updateRowBodySchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const row = await updateRow(params.entity, rowId, parsed.data.values);
          return apiSuccess(row);
        } catch (error) {
          return handleApiError(error);
        }
      },
      DELETE: async ({ params }) => {
        try {
          const rowId = Number(params.rowId);
          if (!Number.isInteger(rowId) || rowId <= 0) {
            return apiError("validation_error", "Invalid row id", 400);
          }

          const row = await deleteRow(params.entity, rowId);
          return apiSuccess(row);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
