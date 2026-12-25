import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";

export const Route = createFileRoute("/api/integrations/$id/sync")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const run = await syncIntegration(id, userId, getIntegrationSettings());
          return apiSuccess(run, 201);
        }),
    },
  },
});
