import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { stopChat } from "#/lib/chats/turns.ts";

export const Route = createFileRoute("/api/chats/$chatId/stop")({
  server: {
    handlers: {
      /** Answers when nothing of the turn runs any more. */
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          await stopChat(params.chatId, userId);
          return apiSuccess({ stopped: true });
        }),
    },
  },
});
