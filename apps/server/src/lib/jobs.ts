import { type Automations, automationRunHandler } from "@clanki/engine/automations";
import { handleJob, JobRunner } from "@clanki/engine/jobs";
import { integrationJobs, type IntegrationServices } from "@clanki/integrations";
import * as Effect from "effect/Effect";

import { chatJobs, type TurnServices } from "#/lib/chats/index.ts";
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
    ...chatJobs,
    ...integrationJobs,
    handleJob(notificationJob, { run: (job) => Effect.asVoid(sendToPhones(job)) }),
    handleJob(phoneNotificationJob, { run: sendToPhone }),
    handleJob(receiptJob, { run: checkReceipt }),
  ],
  // Also expected errors: nobody waits for the answer of a job.
  onError: captureError,
  endLimit: STOP_LIMITS.jobEnd,
});
