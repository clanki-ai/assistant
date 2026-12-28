import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect, whileSenderWaits } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { connectIcloud } from "@clanki/integrations/icloud/icloud-sync";
import { listIntegrations, requireIntegration } from "@clanki/integrations/integrations";
import { connectMailbox } from "@clanki/integrations/mail/mail-sync";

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
        const id = yield* input.type === "gmail"
          ? whileSenderWaits(request, connectMailbox(userId, input))
          : whileSenderWaits(request, connectIcloud(userId, input));
        return apiSuccess(yield* requireIntegration(id, userId), 201);
      }),
    ),
});
