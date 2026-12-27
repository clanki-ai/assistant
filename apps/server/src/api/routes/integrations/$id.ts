import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "@clanki/integrations/integrations";
import { disconnectMailbox } from "@clanki/integrations/mail/mail-sync";

export const integrationRoute = defineRoute(integrationApi, {
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        yield* requireIntegration(id, userId);
        yield* disconnectMailbox(id);
        return apiSuccess(yield* requireIntegration(id, userId));
      }),
    ),
});
