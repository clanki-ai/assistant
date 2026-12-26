import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatImageApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { findChatImage, findChatRow } from "#/lib/chats/store.ts";

export const chatImageRoute = defineRoute(chatImageApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { id } = yield* findChatRow(params.chatId, userId);
        const { data, mimeType } = yield* findChatImage(id, params.imageId);
        return new Response(new Uint8Array(data), {
          headers: {
            "Content-Type": mimeType,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=31536000, immutable",
          },
        });
      }),
    ),
});
