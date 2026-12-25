import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteChat, getChat } from "#/lib/chats/turns.ts";

export const Route = createFileRoute("/api/chats/$chatId")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) =>
          apiSuccess(await getChat(params.chatId, userId)),
        ),
      DELETE: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          await deleteChat(params.chatId, userId);
          return apiSuccess({ deleted: true });
        }),
    },
  },
});
