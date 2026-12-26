import { defineRoute } from "#/api/route.ts";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { sendMessage } from "#/lib/chats/turns.ts";
import { userMessageSchema } from "@clanki/contracts/chats/types";

export const chatMessagesRoute = defineRoute("/api/chats/$chatId/messages", {
  POST: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const message = await parseApiBody(request, userMessageSchema);
      return apiSuccess(await sendMessage(params.chatId, userId, message), 201);
    }),
});
