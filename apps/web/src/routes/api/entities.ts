import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { createEntity, listEntities, updateEntity } from "#/lib/ontology/entities.ts";
import { createEntitySchema, updateEntitySchema } from "@clanki/contracts/ontology/types";

export const Route = createFileRoute("/api/entities")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          const entities = await listEntities();
          return apiSuccess(entities);
        }),
      POST: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          const body = await parseApiBody(request, createEntitySchema);
          const entity = await createEntity(body);
          return apiSuccess(entity, 201);
        }),
      PATCH: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          const body = await parseApiBody(request, updateEntitySchema);
          const entity = await updateEntity(body);
          return apiSuccess(entity);
        }),
    },
  },
});
