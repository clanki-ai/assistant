import { createFileRoute } from "@tanstack/react-router";

import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { requireAutomation } from "#/lib/automations/registry.ts";
import { listAutomationRuns } from "#/lib/automations/runs.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

export const Route = createFileRoute("/api/automations/$id/runs")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "automation id");
          await requireAutomation(id, userId);
          const runs = await listAutomationRuns(id);
          return apiSuccess(runs);
        }),
    },
  },
});
