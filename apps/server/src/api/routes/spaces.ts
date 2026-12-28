import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spacesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createSpace, listSpaces } from "#/lib/spaces/spaces.ts";

export const spacesRoute = defineRoute(spacesApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(listSpaces, (spaces) => apiSuccess(spaces)),
    ),
  POST: ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { name } = yield* readBody();
        return apiSuccess(yield* createSpace(name), 201);
      }),
    ),
});
