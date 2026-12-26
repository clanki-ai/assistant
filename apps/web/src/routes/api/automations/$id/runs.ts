import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireAutomation } from "#/lib/automations/registry.ts";
import { listAutomationRuns } from "#/lib/automations/runs.ts";

export const Route = createFileRoute("/api/automations/$id/runs")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "automation id");
          await requireAutomation(id, userId);
          const runs = await listAutomationRuns(id);
          return apiSuccess(runs);
        }),
    },
  },
});
