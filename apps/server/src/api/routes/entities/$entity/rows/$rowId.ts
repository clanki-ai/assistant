import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";
import { deleteRow, updateRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowRoute = defineRoute(rowApi, {
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const rowId = requirePositiveIntParam(params.rowId, "row id");
      const body = await readBody();
      const row = await runEffect(
        updateRow(params.entity, rowId, body.values).pipe(
          Effect.provideService(RowSource, { type: "api", userId }),
        ),
      );
      return apiSuccess(row);
    }),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const rowId = requirePositiveIntParam(params.rowId, "row id");
      const row = await runEffect(
        deleteRow(params.entity, rowId).pipe(
          Effect.provideService(RowSource, { type: "api", userId }),
        ),
      );
      return apiSuccess(row);
    }),
});
