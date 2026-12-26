import { defineRoute } from "#/api/route.ts";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { dismissGmailNotice, hasGmailNotice } from "@clanki/integrations/notice";

export const gmailNoticeRoute = defineRoute("/api/integrations/gmail-notice", {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => apiSuccess(await hasGmailNotice())),
  DELETE: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      await dismissGmailNotice();
      return apiSuccess(false);
    }),
});
