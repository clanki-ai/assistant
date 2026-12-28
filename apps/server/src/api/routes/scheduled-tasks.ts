import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { scheduledTasksApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listScheduledTasks } from "#/lib/chats/scheduled-tasks.ts";

export const scheduledTasksRoute = defineRoute(scheduledTasksApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listScheduledTasks(userId), (tasks) => apiSuccess(tasks)),
    ),
});
