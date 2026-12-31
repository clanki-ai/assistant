import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { ReportError } from "@clanki/contracts/errors";

import { handleJob, type JobContext } from "../jobs/index.ts";
import { subscribeAutomationsToRowEvents } from "./dispatch.ts";
import type { StepServices } from "./executor.ts";
import { automationRunJob, type AutomationRunJob } from "./job.ts";
import { executeAutomationRun, recordAutomationRunFailure } from "./run.ts";
import { makeScheduler } from "./scheduler.ts";

/** What automations need from the app around them, next to `ConnectedTools`. */
export type AutomationsOptions<R> = StepServices<R> & { onError: ReportError };

/** Saves a run for each row and time that starts an automation. The job runner does them. */
export class Automations extends Context.Service<
  Automations,
  {
    /** Starts the schedules. Not part of the layer, because the server first cleans up at startup. */
    readonly start: Effect.Effect<void>;
    readonly stop: Effect.Effect<void>;
    /** Only for `automationRunHandler`. */
    readonly run: (
      job: AutomationRunJob,
      context: JobContext,
    ) => ReturnType<typeof executeAutomationRun>;
  }
>()("@clanki/engine/automations/Automations") {
  static readonly layer = <R>(options: AutomationsOptions<R>) =>
    Layer.effect(this, makeAutomations(options));
}

const makeAutomations = Effect.fnUntraced(function* <R>({
  generate,
  sendNotification,
  startTask,
  useWebsite,
  onError,
}: AutomationsOptions<R>) {
  const context = yield* Effect.context<R>();
  const services: StepServices = {
    generate: (options) => Effect.provideContext(generate(options), context),
    sendNotification: (notification) =>
      Effect.provideContext(sendNotification(notification), context),
    useWebsite: (lookup) => Effect.provideContext(useWebsite(lookup), context),
    startTask: (task) => Effect.provideContext(startTask(task), context),
  };
  // Not in `start`, which comes after the mail: a row that is written before this never gets its run.
  subscribeAutomationsToRowEvents(onError);
  const { start, stop } = yield* makeScheduler(onError);

  return {
    start,
    stop,
    run: (job: AutomationRunJob, jobContext: JobContext) =>
      executeAutomationRun(job, jobContext, services),
  };
});

/** For the job runner. */
export const automationRunHandler = handleJob(automationRunJob, {
  run: (job, context) => Automations.use(({ run }) => run(job, context)),
  onFailed: recordAutomationRunFailure,
});
