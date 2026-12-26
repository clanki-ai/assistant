import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { insertRows, listRowsFromQuery } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowsRoute = defineRoute(rowsApi, {
  GET: async ({ request, params, readQuery }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { searchParams } = new URL(request.url);
        const query = yield* readQuery();
        return apiSuccess(yield* listRowsFromQuery(params.entity, searchParams, query));
      }),
    ),
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { rows } = yield* readBody();
        return apiSuccess(yield* insertRows(params.entity, rows), 201);
      }).pipe(Effect.provideService(RowSource, { type: "api", userId })),
    ),
});
