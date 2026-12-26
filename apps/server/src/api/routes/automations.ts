import { defineRoute } from "#/api/route.ts";
import { automationsApi } from "@clanki/contracts/api/endpoints";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";
import { createAutomation, listAutomations } from "@clanki/engine/automations/registry";

export const automationsRoute = defineRoute(automationsApi, {
  GET: async ({ request }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const automations = await runEffect(listAutomations(userId));
      return apiSuccess(automations);
    }),
  POST: async ({ request, readBody }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const body = await readBody();
      const automation = await runEffect(createAutomation(userId, body));
      return apiSuccess(automation, 201);
    }),
});
