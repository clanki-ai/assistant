import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { entitiesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createEntity, listEntities, updateEntity } from "@clanki/ontology/entities";

export const entitiesRoute = defineRoute(entitiesApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(listEntities(), (entities) => apiSuccess(entities)),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const body = yield* readBody();
        return apiSuccess(yield* createEntity(body), 201);
      }),
    ),
  PATCH: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const body = yield* readBody();
        return apiSuccess(yield* updateEntity(body));
      }),
    ),
});
