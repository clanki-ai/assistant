import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { listIntegrationSyncRuns } from "#/lib/integrations/sync.ts";

function parseIntegrationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export const Route = createFileRoute("/api/integrations/$id/runs")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseIntegrationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid integration id", 400);
          }

          const runs = await listIntegrationSyncRuns(id, userId);
          return apiSuccess(runs);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
