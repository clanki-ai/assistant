import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationsApi } from "@clanki/contracts/api/endpoints";

import { requireModelChoice } from "#/lib/ai/service.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createAutomation, listAutomations } from "@clanki/engine/automations/registry";

export const automationsRoute = defineRoute(automationsApi, {
  GET: ({ userId }) => listAutomations(userId),
  POST: ({ userId, readBody }) =>
    Effect.gen(function* () {
      const body = yield* readBody();
      yield* requireModelChoice(body.modelChoice);
      return apiSuccess(yield* createAutomation(userId, body), 201);
    }),
});
