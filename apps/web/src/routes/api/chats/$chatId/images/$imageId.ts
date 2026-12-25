import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { findChatImage, findChatRow } from "#/lib/chats/store.ts";

export const Route = createFileRoute("/api/chats/$chatId/images/$imageId")({
  server: {
    handlers: {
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
    },
  },
});
