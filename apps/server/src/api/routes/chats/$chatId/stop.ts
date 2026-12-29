import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatStopApi } from "@clanki/contracts/api/endpoints";

import { stopChat } from "#/lib/chats/index.ts";

export const chatStopRoute = defineRoute(chatStopApi, {
  POST: ({ userId, params }) => Effect.as(stopChat(params.chatId, userId), { stopped: true }),
});
