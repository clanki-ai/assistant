import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiSettingsApi } from "@clanki/contracts/api/endpoints";

import { requireModelChoice } from "#/lib/ai/service.ts";
import { chooseModelForNewChats, loadAiSettings } from "#/lib/ai/settings.ts";

export const aiSettingsRoute = defineRoute(aiSettingsApi, {
  GET: () => loadAiSettings,
  PATCH: ({ readBody }) =>
    Effect.gen(function* () {
      const { chat } = yield* readBody();
      yield* chooseModelForNewChats(yield* requireModelChoice(chat));
      return { chat };
    }),
});
