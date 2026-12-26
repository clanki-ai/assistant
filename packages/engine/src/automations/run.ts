import { NonRetryableJobError, type JobContext } from "../jobs/index.ts";
import type { RunWithDb } from "@clanki/db/service";
import { AI_NOT_CONFIGURED, AiPermanentError, isAppError } from "@clanki/contracts/errors";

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
import type { AutomationStep } from "@clanki/contracts/automations/types";
import { log } from "@clanki/contracts/log";

function toStepError(step: AutomationStep, error: unknown): Error {
  const message = error instanceof Error ? error.message : "Automation step failed";
  const fullMessage = `automation step "${step.key}" (${step.type}) failed: ${message}`;

  return error instanceof AiPermanentError ||
    (isAppError(error) && error.code === AI_NOT_CONFIGURED)
    ? new NonRetryableJobError(fullMessage, { cause: error })
    : new Error(fullMessage, { cause: error });
}

/**
 * Executes the steps of a run in order. Each result is saved before the next step
 * starts, so a run that is retried or resumed after a restart skips finished steps.
 */
export async function executeAutomationRun(
  job: AutomationRunJob,
  { signal, checkpoint }: JobContext,
  generate: GenerateStructured,
  runEffect: RunWithDb,
): Promise<void> {
  const run = await findAutomationRun(job);
  const automation = await getAutomationByIdForExecution(job.automationId);
  if (!run || !automation) {
    // Deleting an automation deletes its runs, so there is nothing left to do.
    log.info("Skipping run of a deleted automation", job);
    return;
  }

  if (isTerminalRunStatus(run.status)) {
    return;
  }

  await markAutomationRunRunning(run.id);
  const stepResults = { ...run.stepResults };

  for (const step of run.definitionSnapshot.steps) {
    if (Object.hasOwn(stepResults, step.key)) {
      continue;
    }

    signal.throwIfAborted();

    try {
      stepResults[step.key] = await executeAutomationStep(
        step,
        { trigger: run.triggerSnapshot, steps: { ...stepResults } },
        { userId: automation.userId, automationRunId: run.id, signal, generate, runEffect },
      );
    } catch (error) {
      throw toStepError(step, error);
    }

    await persistAutomationRunStepResults(run.id, stepResults);
    await checkpoint();
  }

  await markAutomationRunSuccess(run.id, stepResults);
}

export async function recordAutomationRunFailure(
  job: AutomationRunJob,
  error: Error,
): Promise<void> {
  const run = await findAutomationRun(job);
  if (run && !isTerminalRunStatus(run.status)) {
    await markAutomationRunFailed(run.id, error.message);
  }
}
