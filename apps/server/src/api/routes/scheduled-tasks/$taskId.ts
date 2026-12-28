import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { scheduledTaskApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { cancelScheduledTask } from "#/lib/chats/scheduled-tasks.ts";

export const scheduledTaskRoute = defineRoute(scheduledTaskApi, {
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(cancelScheduledTask(userId, params.taskId), apiSuccess({ cancelled: true })),
    ),
});
