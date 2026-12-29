import { defineRoute } from "#/api/route.ts";
import { scheduledTasksApi } from "@clanki/contracts/api/endpoints";

import { listScheduledTasks } from "#/lib/chats/index.ts";

export const scheduledTasksRoute = defineRoute(scheduledTasksApi, {
  GET: ({ userId }) => listScheduledTasks(userId),
});
