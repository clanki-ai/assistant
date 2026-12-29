import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { scheduledTaskApi } from "@clanki/contracts/api/endpoints";

import { cancelScheduledTask } from "#/lib/chats/scheduled-tasks.ts";

export const scheduledTaskRoute = defineRoute(scheduledTaskApi, {
  DELETE: ({ userId, params }) =>
    Effect.as(cancelScheduledTask(userId, params.taskId), { cancelled: true }),
});
