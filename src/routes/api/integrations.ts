import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { createIntegration, listIntegrations } from "#/lib/integrations/integrations.ts";
import { setupGmailWatch } from "#/lib/integrations/gmail/watch.ts";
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

          const integration = await createIntegration(userId, parsed.data);

          if (integration.type === "gmail" && integration.status === "connected") {
            try {
              await setupGmailWatch(integration.id, userId);
              await syncIntegration(integration.id, userId);
            } catch (error) {
              console.error(`Initial Gmail setup failed for integration ${integration.id}:`, error);
            }
          }

          return apiSuccess(integration, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
