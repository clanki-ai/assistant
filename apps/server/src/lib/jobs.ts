import { type Automations, automationRunHandler } from "@clanki/engine/automations";
import { handleJob, JobPostponed, JobRunner } from "@clanki/engine/jobs";
import { integrationJobs, type IntegrationServices } from "@clanki/integrations";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import * as Effect from "effect/Effect";

import { scheduledTaskJob } from "#/lib/chats/scheduled-tasks.ts";
import { taskRetryJob } from "#/lib/chats/task-retries.ts";
import { NoRoomForTask, retryTask, startThreadTask, type TurnServices } from "#/lib/chats/turns.ts";
import {
  checkReceipt,
  notificationJob,
  phoneNotificationJob,
  receiptJob,
  sendToPhone,
  sendToPhones,
} from "#/lib/notifications.ts";
import { captureError } from "#/lib/sentry/capture.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

export const jobRunnerLayer = JobRunner.layer<Automations | TurnServices | IntegrationServices>({
  handlers: [
    automationRunHandler,
    handleJob(scheduledTaskJob, {
      run: ({ userId, ...task }) =>
        startThreadTask(userId, null, task).pipe(
          // Also without an AI, so that it is not lost before the user has set one up.
          Effect.mapError((error) => new JobPostponed(error.message)),
          Effect.andThen(Effect.sync(() => announce([topics.scheduledTasks]))),
        ),
    }),
    handleJob(taskRetryJob, {
      run: (retry) =>
        retryTask(retry).pipe(
          Effect.mapError((error) =>
            error instanceof NoRoomForTask ? new JobPostponed(error.message) : error,
          ),
        ),
    }),
    ...integrationJobs,
    handleJob(notificationJob, { run: (job) => Effect.asVoid(sendToPhones(job)) }),
    handleJob(phoneNotificationJob, { run: sendToPhone }),
    handleJob(receiptJob, { run: checkReceipt }),
  ],
  // Also expected errors: nobody waits for the answer of a job.
  onError: captureError,
  endLimit: STOP_LIMITS.jobEnd,
});
