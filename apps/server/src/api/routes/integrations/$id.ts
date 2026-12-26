import { defineRoute } from "#/api/route.ts";
import { integrationApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "@clanki/integrations/integrations";
import { getMail } from "#/lib/mail.ts";

export const integrationRoute = defineRoute(integrationApi, {
  /** Deletes the key. What was imported stays, and connecting again goes on with it. */
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const id = requirePositiveIntParam(params.id, "integration id");
      await requireIntegration(id, userId);
      await getMail().disconnect(id);
      return apiSuccess(await requireIntegration(id, userId));
    }),
});
