import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { createAutomation, listAutomations } from "#/lib/automations/registry.ts";
import { createAutomationSchema } from "@clanki/contracts/automations/types";

export const Route = createFileRoute("/api/automations")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const automations = await listAutomations(userId);
          return apiSuccess(automations);
        }),
      POST: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const body = await parseApiBody(request, createAutomationSchema);
          const automation = await createAutomation(userId, body);
          return apiSuccess(automation, 201);
        }),
    },
  },
});
