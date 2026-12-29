import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceTableApi } from "@clanki/contracts/api/endpoints";

import { listSpaces, shareTable, unshareTable } from "#/lib/spaces/spaces.ts";

export const spaceTableRoute = defineRoute(spaceTableApi, {
  PUT: ({ params }) =>
    Effect.gen(function* () {
      yield* shareTable(params.id, params.entity);
      return yield* listSpaces;
    }),
  DELETE: ({ params }) =>
    Effect.gen(function* () {
      yield* unshareTable(params.id, params.entity);
      return yield* listSpaces;
    }),
});
