import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { listIntegrationTypes } from "#/lib/integrations/registry.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

export const Route = createFileRoute("/api/integrations/types")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          await requireUserId(request);
          return apiSuccess(listIntegrationTypes());
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
