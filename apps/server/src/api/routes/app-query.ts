import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appQueryApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect, whileSenderWaits } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEntityQuery } from "@clanki/ontology/entity-query";

const MAX_BODY_BYTES = 200_000;

export const appQueryRoute = defineRoute(appQueryApi, {
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const input = yield* readBody(MAX_BODY_BYTES);
        // Few can run at once, so one that a page has stopped must not keep its place.
        return apiSuccess(yield* whileSenderWaits(request, runEntityQuery(input)));
      }),
    ),
});
