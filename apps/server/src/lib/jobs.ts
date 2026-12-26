import type { Db } from "@clanki/db/service";
import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { handleJob, JobRunner } from "@clanki/engine/jobs";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { type MailSync, runMailSyncJob } from "@clanki/integrations/mail/mail-sync";
import type { MailSettings } from "@clanki/integrations/mail/settings";
import * as Effect from "effect/Effect";

import { generateStructured } from "#/lib/ai/generate.ts";
import type { AiProviders } from "#/lib/ai/service.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** Everything that runs in the background. `startRuntime()` lets it begin. */
export const jobRunnerLayer = JobRunner.layer<AiProviders | Db | MailSettings | MailSync>({
  handlers: [
    handleJob(automationRunJob, {
      run: Effect.fnUntraced(function* (job, context) {
        const runEffect = Effect.runPromiseWith(yield* Effect.context<AiProviders | Db>());
        yield* executeAutomationRun(job, context, ({ signal, ...options }) =>
          runEffect(generateStructured(options), { signal }),
        );
      }),
      onFailed: recordAutomationRunFailure,
    }),
    handleJob(mailSyncJob, { run: runMailSyncJob }),
  ],
  onError: captureUnexpectedError,
  endLimit: STOP_LIMITS.jobEnd,
});
