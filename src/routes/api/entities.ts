import { createFileRoute } from "@tanstack/react-router";

import { requireApiSession } from "#/lib/api/auth.ts";
import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { createEntity, listEntities, updateEntity } from "#/lib/ontology/entities.ts";
import { createEntitySchema, updateEntitySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const entities = await listEntities();
          return apiSuccess(entities);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const body = await parseJsonBody(request);
          const parsed = createEntitySchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const entity = await createEntity(parsed.data);
          return apiSuccess(entity, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
      PATCH: async ({ request }) => {
        try {
          const body = await parseJsonBody(request);
          const parsed = updateEntitySchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const entity = await updateEntity(parsed.data);
          return apiSuccess(entity);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
