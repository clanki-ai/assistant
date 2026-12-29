import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessageApi } from "@clanki/contracts/api/endpoints";

import { takeMessageBack } from "#/lib/chats/turns.ts";

export const chatMessageRoute = defineRoute(chatMessageApi, {
  DELETE: ({ userId, params }) =>
    Effect.gen(function* () {
      yield* takeMessageBack(params.chatId, userId, params.messageId);
      return { removed: true };
    }),
});
