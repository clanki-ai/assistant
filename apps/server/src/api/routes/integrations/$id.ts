import { defineRoute } from "#/api/route.ts";
import { integrationApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "@clanki/integrations/integrations";
import { disconnectMailbox } from "@clanki/integrations/mail/mail-sync";
import { runEffect } from "#/lib/services.ts";

export const integrationRoute = defineRoute(integrationApi, {
  /** Deletes the key. What was imported stays, and connecting again goes on with it. */
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const id = requirePositiveIntParam(params.id, "integration id");
      await runEffect(requireIntegration(id, userId));
      await runEffect(disconnectMailbox(id));
      return apiSuccess(await runEffect(requireIntegration(id, userId)));
    }),
});
