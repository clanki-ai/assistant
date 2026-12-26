import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "#/lib/integrations/integrations.ts";
import { getMail } from "#/lib/mail.ts";

export const Route = createFileRoute("/api/integrations/$id")({
  server: {
    handlers: {
      /** Deletes the key. What was imported stays, and connecting again goes on with it. */
      DELETE: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "integration id");
          await requireIntegration(id, userId);
          await getMail().disconnect(id);
          return apiSuccess(await requireIntegration(id, userId));
        }),
    },
  },
});
