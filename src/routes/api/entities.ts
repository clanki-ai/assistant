import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { createEntity, listEntities, updateEntity } from "#/lib/ontology/entities.ts";
import { createEntitySchema, updateEntitySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities")({
  server: {
    handlers: {
      GET: async () =>
        runApiHandler(async () => {
          const entities = await listEntities();
          return apiSuccess(entities);
        }),
      POST: async ({ request }) =>
        runApiHandler(async () => {
          const body = await parseApiBody(request, createEntitySchema);
          const entity = await createEntity(body);
          return apiSuccess(entity, 201);
        }),
      PATCH: async ({ request }) =>
        runApiHandler(async () => {
          const body = await parseApiBody(request, updateEntitySchema);
          const entity = await updateEntity(body);
          return apiSuccess(entity);
        }),
    },
  },
});
