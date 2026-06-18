import { createFileRoute } from "@tanstack/react-router";

import { handleGmailPushHttpRequest } from "#/lib/integrations/gmail/push-handler.ts";

export const Route = createFileRoute("/api/integrations/gmail/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Cloudflare production uses server.ts + waitUntil. Local/preview falls back
        // to inline sync when no execution context is available.
        const ctx: Pick<ExecutionContext, "waitUntil"> = {
          waitUntil(promise) {
            void promise;
          },
        };

        return handleGmailPushHttpRequest(request, ctx);
      },
    },
  },
});
