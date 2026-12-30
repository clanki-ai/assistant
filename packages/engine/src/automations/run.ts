import { and, eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { isObject } from "effect/Predicate";

import { log } from "@clanki/contracts/log";
import { topics } from "@clanki/contracts/topics";
import type {
  AutomationRunStatus,
  AutomationStep,
  RunContext,
  TriggerEvent,
} from "@clanki/contracts/automations/types";
import { announce } from "@clanki/db/changes";
import { automationRuns } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { JobPostponed, NonRetryableJobError, type JobContext } from "../jobs/index.ts";
import { StepFailed } from "./errors.ts";
import { executeAutomationStep, type StepServices } from "./executor.ts";
import type { AutomationRunJob } from "./job.ts";
import { getAutomationByIdForExecution } from "./registry.ts";
import { formatStepFailure } from "./run-failure.ts";
import { findAutomationRun, isTerminalRunStatus } from "./runs.ts";
import { findToday } from "./today.ts";

const moveRun = (
  runId: number,
  changes: Partial<typeof automationRuns.$inferInsert>,
  onlyWhile?: AutomationRunStatus,
) =>
  query(async (db) => {
    const moved = await db
      .update(automationRuns)
      .set(changes)
      .where(
        and(
          eq(automationRuns.id, runId),
          onlyWhile ? eq(automationRuns.status, onlyWhile) : undefined,
        ),
      )
      .returning({ automationId: automationRuns.automationId });
    // None when a run that failed before is tried again.
    for (const { automationId } of moved) {
      announce([topics.automationRuns(automationId)]);
    }
  });

const markRunning = (runId: number) =>
  moveRun(runId, { status: "running", startedAt: new Date() }, "pending");

const saveStepResults = (runId: number, stepResults: Record<string, unknown>) =>
  query((db) =>
    db
      .update(automationRuns)
      .set({ stepResults: JSON.stringify(stepResults) })
      .where(eq(automationRuns.id, runId)),
  );

const markSuccess = (runId: number) =>
  moveRun(runId, { status: "success", finishedAt: new Date() });

const markFailed = (runId: number, message: string) =>
  moveRun(runId, { status: "failed", error: message, finishedAt: new Date() });

function toStepError(
  step: AutomationStep,
  cause: unknown,
): JobPostponed | NonRetryableJobError | StepFailed {
  if (cause instanceof JobPostponed) {
    return cause;
  }
  const reason = cause instanceof Error ? cause.message : "Automation step failed";
  const message = formatStepFailure(step, reason);

  return cause instanceof NonRetryableJobError
    ? new NonRetryableJobError(message, { cause })
    : new StepFailed(message, { cause });
}

/** The row is stored with the event, but the steps know it as something of its own. */
function splitEvent(event: TriggerEvent): Omit<RunContext, "steps"> {
  if (event.type !== "schedule") {
    return { trigger: event };
  }
  const { each, ...trigger } = event;
  return { trigger, ...(each && { each }) };
}

/** Saved before the call of a tool, because nothing tells whether a call that was cut off worked. */
const STARTED = { started: true };

const wasCutOff = ({ type }: AutomationStep, result: unknown) =>
  type === "call_tool" && isObject(result) && result.started === true;

export const executeAutomationRun = Effect.fnUntraced(function* (
  job: AutomationRunJob,
  { checkpoint }: JobContext,
  services: StepServices,
) {
  const run = yield* findAutomationRun(job);
  const automation = yield* getAutomationByIdForExecution(job.automationId);
  if (!run || !automation) {
    log.info("Skipping run of a deleted automation", job);
    return;
  }

  if (isTerminalRunStatus(run.status)) {
    return;
  }

  yield* markRunning(run.id);
  const { definitionSnapshot, triggerSnapshot } = run;
  const startingPoint = splitEvent(triggerSnapshot);
  const today = findToday(
    definitionSnapshot.trigger,
    triggerSnapshot.type === "schedule" ? triggerSnapshot.scheduledAt : triggerSnapshot.occurredAt,
  );
  const stepResults = { ...run.stepResults };

  // An interruption between a step and the save of its result would do the step again.
  const runStep = Effect.fnUntraced(function* (step: AutomationStep) {
    const isCall = step.type === "call_tool";
    if (isCall) {
      yield* saveStepResults(run.id, { ...stepResults, [step.key]: STARTED });
    }
    stepResults[step.key] = yield* executeAutomationStep(
      step,
      { ...startingPoint, steps: { ...stepResults } },
      {
        userId: automation.userId,
        automationName: automation.name,
        automationRunId: run.id,
        stepId: `${run.eventId}/${automation.id}/${step.key}`,
        modelChoice: automation.modelChoice,
        today,
        ...services,
      },
    ).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.interrupt
          : Effect.fail(toStepError(step, Cause.squash(cause))),
      ),
      Effect.tapError((error) =>
        isCall && error instanceof StepFailed ? saveStepResults(run.id, stepResults) : Effect.void,
      ),
    );
    yield* saveStepResults(run.id, stepResults);
    yield* checkpoint;
  }, Effect.uninterruptible);

  for (const step of definitionSnapshot.steps) {
    if (!Object.hasOwn(stepResults, step.key)) {
      yield* runStep(step);
    } else if (wasCutOff(step, stepResults[step.key])) {
      const cause = new NonRetryableJobError(
        "Clanki stopped during the call. It may have taken effect, so it was not made again",
      );
      return yield* Effect.fail(toStepError(step, cause));
    }
  }

  yield* markSuccess(run.id);
});

export const recordAutomationRunFailure = Effect.fnUntraced(function* (
  job: AutomationRunJob,
  error: Error,
) {
  const run = yield* findAutomationRun(job);
  if (run && !isTerminalRunStatus(run.status)) {
    yield* markFailed(run.id, error.message);
  }
});
