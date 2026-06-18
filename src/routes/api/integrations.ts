import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import {
  createIntegration,
  getIntegrationById,
  listIntegrations,
} from "#/lib/integrations/integrations.ts";
import { setupGmailWatch } from "#/lib/integrations/gmail/watch.ts";
import { getPostHogClient } from "#/lib/posthog-server.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";
import { createIntegrationSchema } from "#/lib/integrations/types.ts";

export const Route = createFileRoute("/api/integrations")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const userId = await requireUserId(request);
          const integrations = await listIntegrations(userId);
          return apiSuccess(integrations);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const userId = await requireUserId(request);
          const body = await parseJsonBody(request);
          const parsed = createIntegrationSchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          let integration = await createIntegration(userId, parsed.data);

          if (integration.status === "connected") {
            try {
              await setupGmailWatch(integration.id, userId);
            } catch (error) {
              console.error(`Gmail watch setup failed for integration ${integration.id}:`, error);
            }

            await syncIntegration(integration.id, userId);
            const refreshed = await getIntegrationById(integration.id, userId);
            if (refreshed) {
              integration = refreshed;
            }
          }

          getPostHogClient().capture({
            distinctId: userId,
            event: "integration_created",
            properties: {
              integration_type: integration.type,
              integration_id: integration.id,
              integration_status: integration.status,
              $session_id: request.headers.get("X-PostHog-Session-Id") ?? undefined,
            },
          });

          return apiSuccess(integration, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
