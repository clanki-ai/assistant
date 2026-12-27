import type { Db } from "@clanki/db/service";
import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { handleJob, JobRunner } from "@clanki/engine/jobs";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { type MailSync, runMailSyncJob } from "@clanki/integrations/mail/mail-sync";
import type { MailSettings } from "@clanki/integrations/mail/settings";
import * as Effect from "effect/Effect";

import { generateStructured } from "#/lib/ai/generate.ts";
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

export const jobRunnerLayer = JobRunner.layer<Db | MailSettings | MailSync>({
  handlers: [
    handleJob(automationRunJob, {
      run: Effect.fnUntraced(function* (job, context) {
        const services = yield* Effect.context<Db>();
        yield* executeAutomationRun(job, context, {
          generate: (options) => Effect.provideContext(generateStructured(options), services),
          sendNotification: sendAutomationNotification,
        });
      }),
      onFailed: recordAutomationRunFailure,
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
