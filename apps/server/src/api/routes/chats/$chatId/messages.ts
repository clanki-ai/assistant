import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessagesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { sendMessage } from "#/lib/chats/turns.ts";
import { attempt } from "@clanki/contracts/effect";

export const chatMessagesRoute = defineRoute(chatMessagesApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const message = yield* attempt(() => readBody());
        return apiSuccess(yield* sendMessage(params.chatId, userId, message), 201);
      }),
    ),
});
