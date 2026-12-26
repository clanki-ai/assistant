import { defineRoute } from "#/api/route.ts";
import { chatImageApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { findChatImage, findChatRow } from "#/lib/chats/store.ts";

export const chatImageRoute = defineRoute(chatImageApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const { id } = await findChatRow(params.chatId, userId);
      const { data, mimeType } = await findChatImage(id, params.imageId);
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": mimeType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=31536000, immutable",
        },
      });
    }),
});
