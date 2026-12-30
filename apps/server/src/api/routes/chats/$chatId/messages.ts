import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessagesApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { getOlderMessages, sendMessage } from "#/lib/chats/index.ts";

export const chatMessagesRoute = defineRoute(chatMessagesApi, {
  GET: ({ userId, params, readQuery }) =>
    Effect.flatMap(readQuery(), (page) => getOlderMessages(params.chatId, userId, page)),
  POST: ({ userId, params, readBody, readQuery }) =>
    Effect.gen(function* () {
      const { after } = yield* readQuery();
      const message = yield* readBody();
      return apiSuccess(yield* sendMessage(params.chatId, userId, message, after), 201);
    }),
});
