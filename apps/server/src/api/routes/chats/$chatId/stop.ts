import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatStopApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { stopChat } from "#/lib/chats/turns.ts";

export const chatStopRoute = defineRoute(chatStopApi, {
  /** Answers when nothing of the turn runs any more. */
  POST: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(stopChat(params.chatId, userId), apiSuccess({ stopped: true })),
    ),
});
