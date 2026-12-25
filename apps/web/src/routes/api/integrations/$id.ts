import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiError, apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import { deleteIntegration, getIntegrationById } from "#/lib/integrations/integrations.ts";

export const Route = createFileRoute("/api/integrations/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const integration = await getIntegrationById(id, userId);
          if (!integration) {
            return apiError("integration_not_found", `Integration ${id} not found`, 404);
          }

          return apiSuccess(integration);
        }),
      DELETE: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const integration = await deleteIntegration(id, userId, getIntegrationSettings());
          return apiSuccess(integration);
        }),
    },
  },
});
