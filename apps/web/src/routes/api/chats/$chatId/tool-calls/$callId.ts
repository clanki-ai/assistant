import { createFileRoute } from "@tanstack/react-router";

import { z } from "zod";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { decideToolCall } from "#/lib/chats/turns.ts";

const decisionSchema = z.object({ approved: z.boolean() });

export const Route = createFileRoute("/api/chats/$chatId/tool-calls/$callId")({
  server: {
    handlers: {
      /** Approves or declines a call. What runs is the recorded call, so there is no input here. */
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const { approved } = await parseApiBody(request, decisionSchema);
          await decideToolCall(params.chatId, userId, params.callId, approved);
          return apiSuccess({ approved });
        }),
    },
  },
});
