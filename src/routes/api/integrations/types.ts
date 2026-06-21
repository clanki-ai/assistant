import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { listIntegrationTypes } from "#/lib/integrations/registry.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

export const Route = createFileRoute("/api/integrations/types")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runApiHandler(async () => {
          await requireUserId(request);
          return apiSuccess(listIntegrationTypes());
        }),
    },
  },
});
