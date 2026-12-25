import { createFileRoute } from "@tanstack/react-router";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import {
  createIntegration,
  getIntegrationById,
  listIntegrations,
} from "#/lib/integrations/integrations.ts";
import { setupGmailWatch } from "#/lib/integrations/gmail/watch.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";
import { createIntegrationSchema } from "#/lib/integrations/types.ts";

export const Route = createFileRoute("/api/integrations")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const integrations = await listIntegrations(userId);
          return apiSuccess(integrations);
        }),
      POST: async ({ request }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const body = await parseApiBody(request, createIntegrationSchema);
          let integration = await createIntegration(userId, body);

          if (integration.status === "connected") {
            try {
              await setupGmailWatch(integration.id, userId);
            } catch (error) {
              captureUnexpectedError(error, {
                source: "gmail_watch_setup",
                integrationId: integration.id,
              });
            }

            await syncIntegration(integration.id, userId);
            const refreshed = await getIntegrationById(integration.id, userId);
            if (refreshed) {
              integration = refreshed;
            }
          }

          return apiSuccess(integration, 201);
        }),
    },
  },
});
