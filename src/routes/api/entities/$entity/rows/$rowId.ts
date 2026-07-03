import { createFileRoute } from "@tanstack/react-router";

import { requirePositiveIntFromNumber } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { withOptionalSessionRowWriteContext } from "#/lib/automations/write-context.ts";
import { deleteRow, getRow, updateRow } from "#/lib/ontology/rows.ts";
import { updateRowBodySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities/$entity/rows/$rowId")({
  server: {
    handlers: {
      GET: async ({ params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await getRow(params.entity, rowId);
          return apiSuccess(row);
        }),
      PATCH: async ({ request, params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const body = await parseApiBody(request, updateRowBodySchema);
          const row = await withOptionalSessionRowWriteContext(request, "api", () =>
            updateRow(params.entity, rowId, body.values),
          );
          return apiSuccess(row);
        }),
      DELETE: async ({ request, params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await withOptionalSessionRowWriteContext(request, "api", () =>
            deleteRow(params.entity, rowId),
          );
          return apiSuccess(row);
        }),
    },
  },
});
