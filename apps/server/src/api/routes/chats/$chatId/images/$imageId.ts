import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatImageApi } from "@clanki/contracts/api/endpoints";

import { findChatImage, findChatRow } from "#/lib/chats/store.ts";

export const chatImageRoute = defineRoute(chatImageApi, {
  GET: ({ userId, params }) =>
    Effect.gen(function* () {
      const { id } = yield* findChatRow(params.chatId, userId);
      const { data, mimeType } = yield* findChatImage(id, params.imageId);
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": mimeType,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
});
