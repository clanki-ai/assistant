import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatTasksApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getTasks } from "#/lib/chats/turns.ts";

export const chatTasksRoute = defineRoute(chatTasksApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(getTasks(params.chatId, userId), (tasks) => apiSuccess(tasks)),
    ),
});
