import { createFileRoute } from "@tanstack/react-router";

import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import {
  decodeGmailPushNotification,
  parsePubSubPushBody,
  verifyGmailPushToken,
} from "#/lib/integrations/gmail/push.ts";
import { enqueueGmailSync } from "#/lib/integrations/gmail/sync-job.ts";

export const Route = createFileRoute("/api/integrations/gmail/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const settings = getIntegrationSettings();
        if (!verifyGmailPushToken(request, settings)) {
          return new Response("Unauthorized", { status: 401 });
        }

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }

        const pushBody = parsePubSubPushBody(body);
        if (!pushBody) {
          return new Response("Invalid push payload", { status: 400 });
        }

        const notification = decodeGmailPushNotification(pushBody);
        if (!notification) {
          return new Response("Invalid push payload", { status: 400 });
        }

        // Pub/Sub enforces a short ack deadline, so we never sync inline here:
        // enqueue the work and return immediately. The job runner
        // (see `src/lib/runtime.ts`) performs the actual Gmail sync.
        try {
          await enqueueGmailSync(notification);
          console.info("Gmail push enqueued", {
            emailAddress: notification.emailAddress,
            historyId: notification.historyId,
          });
          return new Response(null, { status: 204 });
        } catch (error) {
          settings.onError(error, {
            source: "gmail_push_enqueue",
            emailAddress: notification.emailAddress,
            historyId: notification.historyId,
          });

          return new Response("Enqueue failed", { status: 500 });
        }
      },
    },
  },
});
