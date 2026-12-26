import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntFromNumber } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "@clanki/ontology/rows";
import { updateRowBodySchema } from "@clanki/contracts/ontology/types";
import { withRowWriteContextAsync } from "@clanki/ontology/write-context";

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
