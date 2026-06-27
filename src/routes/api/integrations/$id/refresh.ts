import { createFileRoute } from "@tanstack/react-router";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { refreshIntegrationStatus, getIntegrationById } from "#/lib/integrations/integrations.ts";
import { isGmailPushConfigured } from "#/lib/integrations/gmail/push.ts";
import { setupGmailWatch } from "#/lib/integrations/gmail/watch.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";

export const Route = createFileRoute("/api/integrations/$id/refresh")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const integration = await refreshIntegrationStatus(id, userId);

          if (integration.status === "connected") {
            const watchMissing =
              !integration.watchExpiration || integration.watchExpiration.getTime() <= Date.now();
            const addressMissing = !integration.gmailAddress;

            if (isGmailPushConfigured() && (watchMissing || addressMissing)) {
              try {
                await setupGmailWatch(id, userId);
              } catch (error) {
                captureUnexpectedError(error, {
                  source: "gmail_watch_setup_refresh",
                  integrationId: id,
                });
              }
            }

            if (!integration.lastSyncAt) {
              try {
                await syncIntegration(id, userId);
              } catch (error) {
                captureUnexpectedError(error, {
                  source: "gmail_bootstrap_sync_refresh",
                  integrationId: id,
                });
              }
            }
          }

          const latest = await getIntegrationById(id, userId);
          return apiSuccess(latest ?? integration);
        }),
    },
  },
});
