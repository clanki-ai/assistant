import { createFileRoute } from "@tanstack/react-router";

import { requirePositiveIntFromNumber } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "#/lib/ontology/rows.ts";
import { updateRowBodySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities/$entity/rows/$rowId")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const body = await parseApiBody(request, updateRowBodySchema);
          const row = await updateRow(params.entity, rowId, body.values);
          return apiSuccess(row);
        }),
      DELETE: async ({ params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await deleteRow(params.entity, rowId);
          return apiSuccess(row);
        }),
    },
  },
});
