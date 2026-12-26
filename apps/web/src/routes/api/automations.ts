import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { createAutomation, listAutomations } from "@clanki/engine/automations/registry";
import { createAutomationSchema } from "@clanki/contracts/automations/types";

export const Route = createFileRoute("/api/automations")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const automations = await listAutomations(userId);
          return apiSuccess(automations);
        }),
      POST: async ({ request }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const body = await parseApiBody(request, createAutomationSchema);
          const automation = await createAutomation(userId, body);
          return apiSuccess(automation, 201);
        }),
    },
  },
});
