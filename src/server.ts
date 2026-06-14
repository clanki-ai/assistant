import handler from "@tanstack/react-start/server-entry";

import { runDueIntegrationSyncs } from "#/lib/integrations/sync.ts";

export default {
  fetch: handler.fetch,
  async scheduled(_event: ScheduledEvent, _env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runDueIntegrationSyncs());
  },
};
