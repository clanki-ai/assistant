import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowsApi } from "@clanki/contracts/api/endpoints";

import {
  runAuthenticatedApiEffect,
  runSpaceApiEffect,
  whileSenderWaits,
} from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireEntityByName } from "@clanki/ontology/entities";
import { insertRows, listRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowsRoute = defineRoute(rowsApi, {
  GET: async ({ request, params, readQuery }) =>
    runSpaceApiEffect(request, (reach) =>
      Effect.gen(function* () {
        yield* requireEntityByName(params.entity, reach);
        const { id, columns, filters, ...options } = yield* readQuery();
        const reading = listRows(params.entity, {
          ...options,
          ...(columns === undefined ? {} : { columns: columns.split(",") }),
          filters: { ...filters, ...(id === undefined ? {} : { id }) },
        });
        // Few can run at once, so one that nobody waits for must not keep its place.
        return apiSuccess(yield* whileSenderWaits(request, reading));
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
