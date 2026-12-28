import type { CallTool } from "@clanki/engine/automations/connected-tools";
import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { handleJob, JobPostponed, JobRunner, NonRetryableJobError } from "@clanki/engine/jobs";
import { IcloudNotReached, IcloudUnanswered } from "@clanki/integrations/icloud/errors";
import { callIcloudTool } from "@clanki/integrations/icloud/tools";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { type MailSync, runMailSyncJob } from "@clanki/integrations/mail/mail-sync";
import type { MailSettings } from "@clanki/integrations/mail/settings";
import { McpUnavailable } from "@clanki/mcp/errors";
import { callTool } from "@clanki/mcp/servers";
import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import type { AppError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import * as Effect from "effect/Effect";

import { generateStructured } from "#/lib/ai/generate.ts";
import { scheduledTaskJob } from "#/lib/chats/scheduled-tasks.ts";
import { taskRetryJob } from "#/lib/chats/task-retries.ts";
import { NoRoomForTask, retryTask, startThreadTask, type TurnServices } from "#/lib/chats/turns.ts";
import {
  checkReceipt,
  notificationJob,
  phoneNotificationJob,
  receiptJob,
  sendAutomationNotification,
  sendToPhone,
  sendToPhones,
} from "#/lib/notifications.ts";
import { captureError } from "#/lib/sentry/capture.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

const failForGood = (error: AppError) => new NonRetryableJobError(error.message, { cause: error });

/** Tries again only when nothing can happen twice. */
const callStepTool = Effect.fnUntraced(function* ({
  serverId,
  userId,
  tool,
  input,
  ...step
}: Parameters<CallTool>[0]) {
  if (serverId === ICLOUD_SERVICE.id) {
    return yield* callIcloudTool({ userId, tool, input, ...step }).pipe(
      Effect.mapError((error) =>
        error instanceof IcloudNotReached || error instanceof IcloudUnanswered
          ? error
          : failForGood(error),
      ),
    );
  }
  return yield* callTool({ id: serverId, userId }, tool, input).pipe(
    // The server did not get the call.
    Effect.mapError((error) => (error instanceof McpUnavailable ? error : failForGood(error))),
  );
});

export const jobRunnerLayer = JobRunner.layer<TurnServices | MailSettings | MailSync>({
  handlers: [
    handleJob(automationRunJob, {
      run: Effect.fnUntraced(function* (job, context) {
        const services = yield* Effect.context<TurnServices>();
        yield* executeAutomationRun(job, context, {
          generate: (options) => Effect.provideContext(generateStructured(options), services),
          sendNotification: sendAutomationNotification,
          callTool: (call) => Effect.provideContext(callStepTool(call), services),
          startTask: ({ userId, modelChoice, ...task }) =>
            startThreadTask(userId, modelChoice, {
              ...task,
              id: crypto.randomUUID(),
              callId: null,
            }).pipe(
              Effect.mapError((error) =>
                error instanceof NoRoomForTask ? new JobPostponed(error.message) : error,
              ),
              Effect.provideContext(services),
            ),
        });
      }),
      onFailed: recordAutomationRunFailure,
    }),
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
    handleJob(mailSyncJob, { run: runMailSyncJob }),
    handleJob(notificationJob, { run: (job) => Effect.asVoid(sendToPhones(job)) }),
    handleJob(phoneNotificationJob, { run: sendToPhone }),
    handleJob(receiptJob, { run: checkReceipt }),
  ],
  // Also expected errors: nobody waits for the answer of a job.
  onError: captureError,
  endLimit: STOP_LIMITS.jobEnd,
});
