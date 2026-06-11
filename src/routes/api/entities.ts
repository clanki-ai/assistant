import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { createEntity, listEntities } from "#/lib/ontology/entities.ts";
import { createEntitySchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/entities")({
  server: {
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
          const bodyResult = await parseJsonBody(request);
          if (!bodyResult.ok) {
            return bodyResult.response;
          }

          const parsed = createEntitySchema.safeParse(bodyResult.data);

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
