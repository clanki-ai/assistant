import { createFileRoute } from "@tanstack/react-router";

import {
  decodeGmailPushNotification,
  verifyGmailPushToken,
  type PubSubPushBody,
} from "#/lib/integrations/gmail/push.ts";
import { handleGmailPushNotification } from "#/lib/integrations/sync.ts";

export const Route = createFileRoute("/api/integrations/gmail/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!verifyGmailPushToken(request)) {
          return new Response("Unauthorized", { status: 401 });
        }

        let body: PubSubPushBody;
        try {
          body = (await request.json()) as PubSubPushBody;
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }

        const notification = decodeGmailPushNotification(body);
        if (!notification) {
          return new Response("Invalid push payload", { status: 400 });
        }

        try {
          const result = await handleGmailPushNotification(notification);
          console.info("Gmail push handled", {
            emailAddress: notification.emailAddress,
            historyId: notification.historyId,
            result,
          });

          return new Response(null, { status: 204 });
        } catch (error) {
          console.error("Gmail push sync failed", {
            emailAddress: notification.emailAddress,
            historyId: notification.historyId,
            error,
          });

          return new Response("Sync failed", { status: 500 });
        }
      },
    },
  },
});
