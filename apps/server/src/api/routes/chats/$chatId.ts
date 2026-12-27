import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { changeChatModel, deleteChat, getChat } from "#/lib/chats/turns.ts";

export const chatRoute = defineRoute(chatApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(getChat(params.chatId, userId), (chat) => apiSuccess(chat)),
    ),
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { model } = yield* readBody();
        yield* changeChatModel(params.chatId, userId, model);
        return apiSuccess({ model });
      }),
    ),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(deleteChat(params.chatId, userId), apiSuccess({ deleted: true })),
    ),
});
