import { defineRoute } from "#/api/route.ts";
import { rowApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "@clanki/ontology/rows";
import { withRowWriteContextAsync } from "@clanki/ontology/write-context";

export const rowRoute = defineRoute(rowApi, {
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const rowId = requirePositiveIntParam(params.rowId, "row id");
      const body = await readBody();
      const row = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
        updateRow(params.entity, rowId, body.values),
      );
      return apiSuccess(row);
    }),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const rowId = requirePositiveIntParam(params.rowId, "row id");
      const row = await withRowWriteContextAsync({ source: { type: "api", userId } }, () =>
        deleteRow(params.entity, rowId),
      );
      return apiSuccess(row);
    }),
});
