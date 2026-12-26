import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { sendMessage } from "#/lib/chats/turns.ts";
import { userMessageSchema } from "@clanki/contracts/chats/types";

export const Route = createFileRoute("/api/chats/$chatId/messages")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const message = await parseApiBody(request, userMessageSchema);
          return apiSuccess(await sendMessage(params.chatId, userId, message), 201);
        }),
    },
  },
});
