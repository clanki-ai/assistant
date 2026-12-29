import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessagesApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { sendMessage } from "#/lib/chats/index.ts";

export const chatMessagesRoute = defineRoute(chatMessagesApi, {
  POST: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const message = yield* readBody();
      return apiSuccess(yield* sendMessage(params.chatId, userId, message), 201);
    }),
});
