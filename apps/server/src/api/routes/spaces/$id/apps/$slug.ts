import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceAppApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listSpaces, shareApp, unshareApp } from "#/lib/spaces/spaces.ts";

export const spaceAppRoute = defineRoute(spaceAppApi, {
  PUT: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* shareApp(params.id, params.slug);
        return apiSuccess(yield* listSpaces);
      }),
    ),
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* unshareApp(params.id, params.slug);
        return apiSuccess(yield* listSpaces);
      }),
    ),
});
