import { defineRoute } from "#/api/route.ts";
import { chatMessagesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { sendMessage } from "#/lib/chats/turns.ts";

export const chatMessagesRoute = defineRoute(chatMessagesApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const message = await readBody();
      return apiSuccess(await sendMessage(params.chatId, userId, message), 201);
    }),
});
