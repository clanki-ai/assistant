import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatApi } from "@clanki/contracts/api/endpoints";

import { changeChatModel, getChat } from "#/lib/chats/index.ts";

export const chatRoute = defineRoute(chatApi, {
  GET: ({ userId, params, readQuery }) =>
    Effect.flatMap(readQuery(), ({ last, from }) =>
      getChat(params.chatId, userId, last === undefined ? undefined : { last, from }),
    ),
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const choice = yield* readBody();
      yield* changeChatModel(params.chatId, userId, choice);
      return choice;
    }),
});
