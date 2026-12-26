import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listIntegrations, requireIntegration } from "@clanki/integrations/integrations";
import { getMail } from "#/lib/mail.ts";

const MAX_BODY_BYTES = 10_000;

export const integrationsRoute = defineRoute(integrationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async (userId) =>
      apiSuccess(await listIntegrations(userId)),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const input = await readBody(MAX_BODY_BYTES);
      const id = await getMail().connect(userId, input);
      return apiSuccess(await requireIntegration(id, userId), 201);
    }),
});
