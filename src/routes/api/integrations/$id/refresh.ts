import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { refreshIntegrationStatus } from "#/lib/integrations/integrations.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

function parseIntegrationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export const Route = createFileRoute("/api/integrations/$id/refresh")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseIntegrationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid integration id", 400);
          }

          const integration = await refreshIntegrationStatus(id, userId);
          return apiSuccess(integration);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
