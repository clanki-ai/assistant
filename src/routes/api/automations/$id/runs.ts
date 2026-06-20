import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { requireAutomation } from "#/lib/automations/registry.ts";
import { listAutomationRuns } from "#/lib/automations/runs.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

function parseAutomationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export const Route = createFileRoute("/api/automations/$id/runs")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseAutomationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid automation id", 400);
          }

          await requireAutomation(id, userId);
          const runs = await listAutomationRuns(id);
          return apiSuccess(runs);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
