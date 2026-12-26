import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";
import { insertRows, listRowsFromQuery } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowsRoute = defineRoute(rowsApi, {
  GET: async ({ request, params, readQuery }) =>
    runAuthenticatedApiHandler(request, async () => {
      const { searchParams } = new URL(request.url);
      return apiSuccess(
        await runEffect(listRowsFromQuery(params.entity, searchParams, readQuery())),
      );
    }),
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const body = await readBody();
      const rows = await runEffect(
        insertRows(params.entity, body.rows).pipe(
          Effect.provideService(RowSource, { type: "api", userId }),
        ),
      );
      return apiSuccess(rows, 201);
    }),
});
