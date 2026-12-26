import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntFromNumber } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "#/lib/ontology/rows.ts";
import { updateRowBodySchema } from "@clanki/contracts/ontology/types";
import { withRowWriteContextAsync } from "#/lib/ontology/write-context.ts";

export const Route = createFileRoute("/api/entities/$entity/rows/$rowId")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const body = await parseApiBody(request, updateRowBodySchema);
          const row = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
            updateRow(params.entity, rowId, body.values),
          );
          return apiSuccess(row);
        }),
      DELETE: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
            deleteRow(params.entity, rowId),
          );
          return apiSuccess(row);
        }),
    },
  },
});
