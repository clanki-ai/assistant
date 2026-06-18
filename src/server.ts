import handler from "@tanstack/react-start/server-entry";

import { handleGmailPushHttpRequest } from "#/lib/integrations/gmail/push-handler.ts";
import { renewExpiringGmailWatches } from "#/lib/integrations/gmail/watch.ts";

export default {
  async fetch(request: Request, _env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/api/integrations/gmail/push") {
      return handleGmailPushHttpRequest(request, ctx);
    }

    return handler.fetch(request);
  },
  async scheduled(_event: ScheduledEvent, _env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(renewExpiringGmailWatches());
  },
};
