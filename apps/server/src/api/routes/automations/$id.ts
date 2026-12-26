import { defineRoute } from "#/api/route.ts";
import { automationApi } from "@clanki/contracts/api/endpoints";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import {
  deleteAutomation,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations/registry";

export const automationRoute = defineRoute(automationApi, {
  GET: async ({ request, params }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const id = requirePositiveIntParam(params.id, "automation id");
      const automation = await requireAutomation(id, userId);
      return apiSuccess(automation);
    }),
  PATCH: async ({ request, params, readBody }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const id = requirePositiveIntParam(params.id, "automation id");
      const body = await readBody();
      const automation = await updateAutomation(id, userId, body);
      return apiSuccess(automation);
    }),
  DELETE: async ({ request, params }) =>
    runApiHandler(async () => {
      const userId = await requireUserId(request);
      const id = requirePositiveIntParam(params.id, "automation id");
      await deleteAutomation(id, userId);
      return apiSuccess({ deleted: true });
    }),
});
