import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { disconnectIntegration } from "@clanki/integrations";

export const integrationRoute = defineRoute(integrationApi, {
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        return apiSuccess(yield* disconnectIntegration(id, userId));
      }),
    ),
});
