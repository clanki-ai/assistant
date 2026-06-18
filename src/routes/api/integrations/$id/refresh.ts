import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { refreshIntegrationStatus, getIntegrationById } from "#/lib/integrations/integrations.ts";
import { isGmailPushConfigured } from "#/lib/integrations/gmail/push.ts";
import { setupGmailWatch } from "#/lib/integrations/gmail/watch.ts";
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

          if (integration.status === "connected") {
            const watchMissing =
              !integration.watchExpiration || integration.watchExpiration.getTime() <= Date.now();
            const addressMissing = !integration.gmailAddress;

            if (isGmailPushConfigured() && (watchMissing || addressMissing)) {
              try {
                await setupGmailWatch(id, userId);
              } catch (error) {
                console.error(
                  `Gmail watch setup failed during refresh for integration ${id}:`,
                  error,
                );
              }
            }
          }

          const latest = await getIntegrationById(id, userId);
          return apiSuccess(latest ?? integration);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
