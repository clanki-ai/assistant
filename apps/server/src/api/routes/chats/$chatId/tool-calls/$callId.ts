import { defineRoute } from "#/api/route.ts";
import { toolCallApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { decideToolCall } from "#/lib/chats/turns.ts";

export const toolCallRoute = defineRoute(toolCallApi, {
  /** Approves or declines a call. What runs is the recorded call, so there is no input here. */
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async (userId) => {
      const { approved } = await readBody();
      await decideToolCall(params.chatId, userId, params.callId, approved);
      return apiSuccess({ approved });
    }),
});
