import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatImageApi } from "@clanki/contracts/api/endpoints";

import { getChatImage } from "#/lib/chats/index.ts";

export const chatImageRoute = defineRoute(chatImageApi, {
  GET: ({ userId, params }) =>
    Effect.gen(function* () {
      const { data, mimeType } = yield* getChatImage(params.chatId, userId, params.imageId);
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": mimeType,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
});
