import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { handleJob, JobRunner } from "@clanki/engine/jobs";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { runMailSyncJob } from "@clanki/integrations/mail/mail-sync";

import { generateStructured } from "#/lib/ai/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** Everything that runs in the background. `startRuntime()` lets it begin. */
export const jobRunnerLayer = JobRunner.layer({
  handlers: [
    handleJob(automationRunJob, {
      run: (job, context) => executeAutomationRun(job, context, generateStructured),
      onFailed: recordAutomationRunFailure,
    }),
    handleJob(mailSyncJob, { run: runMailSyncJob }),
  ],
  onError: captureUnexpectedError,
  endLimit: STOP_LIMITS.jobEnd,
});
