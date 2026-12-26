import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { dismissGmailNotice, hasGmailNotice } from "#/lib/integrations/notice.ts";

export const Route = createFileRoute("/api/integrations/gmail-notice")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => apiSuccess(await hasGmailNotice())),
      DELETE: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          await dismissGmailNotice();
          return apiSuccess(false);
        }),
    },
  },
});
