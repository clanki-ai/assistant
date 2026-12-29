import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect, whileSenderWaits } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { connectIntegration, listIntegrations } from "@clanki/integrations";

const MAX_BODY_BYTES = 10_000;

export const integrationsRoute = defineRoute(integrationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listIntegrations(userId), (integrations) => apiSuccess(integrations)),
    ),
  /** Stops trying when the sender leaves, because nobody learns then that it is connected. */
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const input = yield* readBody(MAX_BODY_BYTES);
        const integration = yield* whileSenderWaits(request, connectIntegration(userId, input));
        return apiSuccess(integration, 201);
      }),
    ),
});
