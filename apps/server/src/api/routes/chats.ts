import { defineRoute } from "#/api/route.ts";
import { chatsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createChat, listChats } from "#/lib/chats/turns.ts";

export const chatsRoute = defineRoute(chatsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async (userId) => apiSuccess(await listChats(userId))),
  /** Starts a chat with its first message. */
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const message = await readBody();
      return apiSuccess(await createChat(userId, message), 201);
    }),
});
