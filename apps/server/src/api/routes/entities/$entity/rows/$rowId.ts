import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteRow, updateRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowRoute = defineRoute(rowApi, {
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const rowId = yield* requirePositiveIntParam(params.rowId, "row id");
        const { values } = yield* readBody();
        return apiSuccess(yield* updateRow(params.entity, rowId, values));
      }).pipe(Effect.provideService(RowSource, { type: "api", userId })),
    ),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const rowId = yield* requirePositiveIntParam(params.rowId, "row id");
        return apiSuccess(yield* deleteRow(params.entity, rowId));
      }).pipe(Effect.provideService(RowSource, { type: "api", userId })),
    ),
});
