import { defineRoute } from "#/api/route.ts";
import { entitiesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";
import { createEntity, listEntities, updateEntity } from "@clanki/ontology/entities";

export const entitiesRoute = defineRoute(entitiesApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      const entities = await runEffect(listEntities());
      return apiSuccess(entities);
    }),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const body = await readBody();
      const entity = await runEffect(createEntity(body));
      return apiSuccess(entity, 201);
    }),
  PATCH: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const body = await readBody();
      const entity = await runEffect(updateEntity(body));
      return apiSuccess(entity);
    }),
});
