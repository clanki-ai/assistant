import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessagesApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { onlyAfter, sendMessage } from "#/lib/chats/index.ts";

export const chatMessagesRoute = defineRoute(chatMessagesApi, {
  POST: ({ userId, params, readBody, readQuery }) =>
    Effect.gen(function* () {
      const { after } = yield* readQuery();
      const message = yield* readBody();
      const chat = yield* sendMessage(params.chatId, userId, message);
      return apiSuccess(onlyAfter(chat, after), 201);
    }),
});
