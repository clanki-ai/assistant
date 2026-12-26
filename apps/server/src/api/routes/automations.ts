import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createAutomation, listAutomations } from "@clanki/engine/automations/registry";

export const automationsRoute = defineRoute(automationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listAutomations(userId), (automations) => apiSuccess(automations)),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const body = yield* readBody();
        return apiSuccess(yield* createAutomation(userId, body), 201);
      }),
    ),
});
