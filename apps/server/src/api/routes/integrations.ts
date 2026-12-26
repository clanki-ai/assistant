import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listIntegrations, requireIntegration } from "@clanki/integrations/integrations";
import { connectMailbox } from "@clanki/integrations/mail/mail-sync";

const MAX_BODY_BYTES = 10_000;

export const integrationsRoute = defineRoute(integrationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listIntegrations(userId), (integrations) => apiSuccess(integrations)),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const input = yield* readBody(MAX_BODY_BYTES);
        const id = yield* connectMailbox(userId, input);
        return apiSuccess(yield* requireIntegration(id, userId), 201);
      }),
    ),
});
