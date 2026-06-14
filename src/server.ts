import handler from "@tanstack/react-start/server-entry";

import { renewExpiringGmailWatches } from "#/lib/integrations/gmail/watch.ts";

export default {
  fetch: handler.fetch,
  async scheduled(_event: ScheduledEvent, _env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(renewExpiringGmailWatches());
  },
};
