import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { entitiesApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { createEntity, listEntities } from "@clanki/ontology/entities";

export const entitiesRoute = defineRoute(entitiesApi, {
  GET: ({ reach }) => listEntities(reach),
  POST: ({ readBody }) =>
    Effect.gen(function* () {
      const body = yield* readBody();
      return apiSuccess(yield* createEntity(body), 201);
    }),
});
