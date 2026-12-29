import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowApi } from "@clanki/contracts/api/endpoints";

import { deleteRow, updateRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

export const rowRoute = defineRoute(rowApi, {
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const { values } = yield* readBody();
      return yield* updateRow(params.entity, params.rowId, values);
    }).pipe(Effect.provideService(RowSource, { type: "api", userId })),
  DELETE: ({ userId, params }) =>
    Effect.gen(function* () {
      return yield* deleteRow(params.entity, params.rowId);
    }).pipe(Effect.provideService(RowSource, { type: "api", userId })),
});
