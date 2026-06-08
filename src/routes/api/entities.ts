import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { requireAuthMiddleware } from "#/lib/auth/middleware.ts";
import { createEntity, listEntities } from "#/lib/ontology/entities.ts";
import { createEntitySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities")({
  server: {
    middleware: [requireAuthMiddleware],
    handlers: {
      GET: async () => {
        try {
          const entities = await listEntities();
          return apiSuccess(entities);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const body = await request.json();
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
    },
  },
});
