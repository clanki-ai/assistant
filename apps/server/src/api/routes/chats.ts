import { defineRoute } from "#/api/route.ts";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { createChat, listChats } from "#/lib/chats/turns.ts";
import { userMessageSchema } from "@clanki/contracts/chats/types";

export const chatsRoute = defineRoute("/api/chats", {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async (userId) => apiSuccess(await listChats(userId))),
  /** Starts a chat with its first message. */
  POST: async ({ request }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const message = await parseApiBody(request, userMessageSchema);
      return apiSuccess(await createChat(userId, message), 201);
    }),
});
