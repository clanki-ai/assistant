import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiSettingsApi } from "@clanki/contracts/api/endpoints";

import { requireModelChoice } from "#/lib/ai/service.ts";
import { chooseModelForNewChats, loadAiSettings } from "#/lib/ai/settings.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const aiSettingsRoute = defineRoute(aiSettingsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () => Effect.map(loadAiSettings, (ai) => apiSuccess(ai))),
  PATCH: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { chat } = yield* readBody();
        yield* chooseModelForNewChats(yield* requireModelChoice(chat));
        return apiSuccess({ chat });
      }),
    ),
});
