import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { getPostHogClient } from "#/lib/posthog-server.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";

function parseIntegrationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export const Route = createFileRoute("/api/integrations/$id/sync")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseIntegrationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid integration id", 400);
          }

          const run = await syncIntegration(id, userId);

          getPostHogClient().capture({
            distinctId: userId,
            event: "integration_synced",
            properties: {
              integration_id: id,
              $session_id: request.headers.get("X-PostHog-Session-Id") ?? undefined,
            },
          });

          return apiSuccess(run, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
