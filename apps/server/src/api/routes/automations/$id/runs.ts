import { defineRoute } from "#/api/route.ts";
import { automationRunsApi } from "@clanki/contracts/api/endpoints";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { requireAutomation } from "@clanki/engine/automations/registry";
import { runEffect } from "#/lib/services.ts";
import { listAutomationRuns } from "@clanki/engine/automations/runs";

export const automationRunsRoute = defineRoute(automationRunsApi, {
  GET: async ({ request, params }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const id = requirePositiveIntParam(params.id, "automation id");
      await runEffect(requireAutomation(id, userId));
      const runs = await runEffect(listAutomationRuns(id));
      return apiSuccess(runs);
    }),
});
