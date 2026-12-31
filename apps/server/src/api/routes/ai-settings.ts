import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiSettingsApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { findModelForNewThread, requireModelChoice } from "#/lib/ai/service.ts";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";

export const aiSettingsRoute = defineRoute(aiSettingsApi, {
  GET: () => Effect.map(untilStopped(findModelForNewThread), (chat) => ({ chat })),
  PATCH: ({ readBody }) =>
    Effect.gen(function* () {
      const { chat } = yield* readBody();
      yield* chooseModelForNewChats(yield* requireModelChoice(chat));
      return { chat };
    }),
});
