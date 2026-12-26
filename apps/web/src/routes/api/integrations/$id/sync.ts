import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "#/lib/integrations/integrations.ts";
import { requireSyncRun } from "#/lib/integrations/sync-runs.ts";
import { getMail } from "#/lib/mail.ts";

export const Route = createFileRoute("/api/integrations/$id/sync")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "integration id");
          await requireIntegration(id, userId);
          const runId = await getMail().syncNow(id);
          return apiSuccess(await requireSyncRun(runId), 201);
        }),
    },
  },
});
