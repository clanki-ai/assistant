import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listIntegrations, requireIntegration } from "@clanki/integrations/integrations";
import { connectMailbox } from "@clanki/integrations/mail/mail-sync";
import { runEffect } from "#/lib/services.ts";

const MAX_BODY_BYTES = 10_000;

export const integrationsRoute = defineRoute(integrationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async (userId) =>
      apiSuccess(await runEffect(listIntegrations(userId))),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const input = await readBody(MAX_BODY_BYTES);
      const id = await runEffect(connectMailbox(userId, input));
      return apiSuccess(await runEffect(requireIntegration(id, userId)), 201);
    }),
});
