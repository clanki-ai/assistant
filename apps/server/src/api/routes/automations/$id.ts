import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationApi } from "@clanki/contracts/api/endpoints";

import { requireModelChoice } from "#/lib/ai/service.ts";
import { deleteAutomation, updateAutomation } from "@clanki/engine/automations/registry";

export const automationRoute = defineRoute(automationApi, {
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const body = yield* readBody();
      if (body.modelChoice) {
        yield* requireModelChoice(body.modelChoice);
      }
      return yield* updateAutomation(params.id, userId, body);
    }),
  DELETE: ({ userId, params }) =>
    Effect.gen(function* () {
      yield* deleteAutomation(params.id, userId);
      return { deleted: true };
    }),
});
