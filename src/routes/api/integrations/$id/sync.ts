import { createFileRoute } from "@tanstack/react-router";

import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { requireUserId } from "#/lib/integrations/session.ts";
import { syncIntegration } from "#/lib/integrations/sync.ts";

export const Route = createFileRoute("/api/integrations/$id/sync")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "integration id");
          const run = await syncIntegration(id, userId);
          return apiSuccess(run, 201);
        }),
    },
  },
});
