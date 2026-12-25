import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { listIntegrationSyncRuns } from "#/lib/integrations/sync.ts";

export const Route = createFileRoute("/api/integrations/$id/runs")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const runs = await listIntegrationSyncRuns(id, userId);
          return apiSuccess(runs);
        }),
    },
  },
});
