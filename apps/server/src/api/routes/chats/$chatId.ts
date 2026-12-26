import { defineRoute } from "#/api/route.ts";
import { chatApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteChat, getChat } from "#/lib/chats/turns.ts";

export const chatRoute = defineRoute(chatApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) =>
      apiSuccess(await getChat(params.chatId, userId)),
    ),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      await deleteChat(params.chatId, userId);
      return apiSuccess({ deleted: true });
    }),
});
