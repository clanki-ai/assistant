import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";

import { log } from "@clanki/contracts/log";
import type { AutomationStep } from "@clanki/contracts/automations/types";

import { NonRetryableJobError, type JobContext } from "../jobs/index.ts";
import { StepFailed } from "./errors.ts";
import { executeAutomationStep, type GenerateStructured } from "./executor.ts";
import type { AutomationRunJob } from "./job.ts";
import { getAutomationByIdForExecution } from "./registry.ts";
import {
  findAutomationRun,
  isTerminalRunStatus,
  markAutomationRunFailed,
  markAutomationRunRunning,
  markAutomationRunSuccess,
  persistAutomationRunStepResults,
} from "./runs.ts";

function toStepError(step: AutomationStep, cause: unknown): NonRetryableJobError | StepFailed {
  const reason = cause instanceof Error ? cause.message : "Automation step failed";
  const message = `automation step "${step.key}" (${step.type}) failed: ${reason}`;

  return cause instanceof NonRetryableJobError
    ? new NonRetryableJobError(message, { cause })
    : new StepFailed(message, { cause });
}

/**
 * Executes the steps of a run in order. Each result is saved before the next step
 * starts, so a run that is retried or resumed after a restart skips finished steps.
 */
export const executeAutomationRun = Effect.fnUntraced(function* (
  job: AutomationRunJob,
  { checkpoint }: JobContext,
  generate: GenerateStructured,
) {
  const run = yield* findAutomationRun(job);
  const automation = yield* getAutomationByIdForExecution(job.automationId);
  if (!run || !automation) {
    // Deleting an automation deletes its runs, so there is nothing left to do.
    log.info("Skipping run of a deleted automation", job);
    return;
  }

  if (isTerminalRunStatus(run.status)) {
    return;
  }

  yield* markAutomationRunRunning(run.id);
  const stepResults = { ...run.stepResults };

  // An interruption between a step and the save of its result would do the step again.
  const runStep = Effect.fnUntraced(function* (step: AutomationStep) {
    stepResults[step.key] = yield* executeAutomationStep(
      step,
      { trigger: run.triggerSnapshot, steps: { ...stepResults } },
      { userId: automation.userId, automationRunId: run.id, generate },
    ).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.interrupt
          : Effect.fail(toStepError(step, Cause.squash(cause))),
      ),
    );
    yield* persistAutomationRunStepResults(run.id, stepResults);
    yield* checkpoint;
  }, Effect.uninterruptible);

  for (const step of run.definitionSnapshot.steps) {
    if (!Object.hasOwn(stepResults, step.key)) {
      yield* runStep(step);
    }
  }

  yield* markAutomationRunSuccess(run.id, stepResults);
});

export const recordAutomationRunFailure = Effect.fnUntraced(function* (
  job: AutomationRunJob,
  error: Error,
) {
  const run = yield* findAutomationRun(job);
  if (run && !isTerminalRunStatus(run.status)) {
    yield* markAutomationRunFailed(run.id, error.message);
  }
});
