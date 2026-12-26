import { defineRoute } from "#/api/route.ts";
import { integrationSyncApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "@clanki/integrations/integrations";
import { syncMailboxNow } from "@clanki/integrations/mail/mail-sync";
import { requireSyncRun } from "@clanki/integrations/sync-runs";
import { runEffect } from "#/lib/services.ts";

export const integrationSyncRoute = defineRoute(integrationSyncApi, {
  POST: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const id = requirePositiveIntParam(params.id, "integration id");
      await runEffect(requireIntegration(id, userId));
      const runId = await runEffect(syncMailboxNow(id));
      return apiSuccess(await runEffect(requireSyncRun(runId)), 201);
    }),
});
