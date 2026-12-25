import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { listIntegrationTypes } from "#/lib/integrations/registry.ts";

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
