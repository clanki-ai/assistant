import { defineRoute } from "#/api/route.ts";
import { chatTasksApi } from "@clanki/contracts/api/endpoints";

import { getTasks } from "#/lib/chats/turns.ts";

export const chatTasksRoute = defineRoute(chatTasksApi, {
  GET: ({ userId, params }) => getTasks(params.chatId, userId),
});
