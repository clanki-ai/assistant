import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceTableApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listSpaces, shareTable, unshareTable } from "#/lib/spaces/spaces.ts";

export const spaceTableRoute = defineRoute(spaceTableApi, {
  PUT: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* shareTable(params.id, params.entity);
        return apiSuccess(yield* listSpaces);
      }),
    ),
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* unshareTable(params.id, params.entity);
        return apiSuccess(yield* listSpaces);
      }),
    ),
});
