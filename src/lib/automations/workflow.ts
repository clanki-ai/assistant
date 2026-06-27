import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "cloudflare:workers";

import { jsonRecordSchema, parseUnknown } from "#/lib/zod/json.ts";

import { executeAutomationStep } from "./executor.ts";
import { getAutomationByIdForExecution } from "./registry.ts";
import {
  getAutomationRunById,
  isTerminalRunStatus,
  markAutomationRunFailed,
  markAutomationRunRunning,
  markAutomationRunSuccess,
  persistAutomationRunStepResults,
} from "./runs.ts";
import { stringifyJson } from "./serialize.ts";
import type { RunContext } from "./types.ts";

type AutomationWorkflowParams = {
  runId: number;
};

const NO_RETRY_STEP_CONFIG = {
  retries: {
    limit: 1,
    delay: 0,
  },
} satisfies WorkflowStepConfig;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toStepResults(value: Record<string, unknown> | null): Record<string, unknown> {
  return value ? { ...value } : {};
}

function buildRunContext(
  trigger: RunContext["trigger"],
  stepResults: Record<string, unknown>,
): RunContext {
  return {
    trigger,
    steps: { ...stepResults },
  };
}

function parseStepResultPayload(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Invalid step result payload");
  }

  return parseUnknown(jsonRecordSchema, parsed, "Invalid step result payload");
}

export class AutomationRunWorkflow extends WorkflowEntrypoint<
  CloudflareEnv,
  AutomationWorkflowParams
> {
  async run(event: WorkflowEvent<AutomationWorkflowParams>, step: WorkflowStep) {
    const { runId } = event.payload;

    const shouldSkip = await step.do("load run", NO_RETRY_STEP_CONFIG, async () => {
      const run = await getAutomationRunById(runId);
      if (!run) {
        throw new Error(`Automation run ${runId} not found`);
      }

      if (isTerminalRunStatus(run.status)) {
        return true;
      }

      if (run.status === "pending") {
        await markAutomationRunRunning(runId);
      }

      return false;
    });

    if (shouldSkip) {
      return;
    }

    try {
      const run = await getAutomationRunById(runId);
      if (!run) {
        throw new Error(`Automation run ${runId} not found`);
      }

      const automation = await getAutomationByIdForExecution(run.automationId);
      if (!automation) {
        throw new Error(`Automation ${run.automationId} not found`);
      }

      const stepResults = toStepResults(run.stepResults);

      for (const automationStep of run.definitionSnapshot.steps) {
        if (automationStep.key in stepResults) {
          continue;
        }

        const outputPayload = await step.do(
          `automation-step:${automationStep.key}`,
          NO_RETRY_STEP_CONFIG,
          async () => {
            const freshRun = await getAutomationRunById(runId);
            const persistedResults = toStepResults(freshRun?.stepResults ?? null);
            if (automationStep.key in persistedResults) {
              const persistedOutput = persistedResults[automationStep.key];
              if (!isRecord(persistedOutput)) {
                throw new Error(`Persisted step result for "${automationStep.key}" is invalid`);
              }
              return stringifyJson(persistedOutput);
            }

            const context = buildRunContext(run.triggerSnapshot, {
              ...stepResults,
              ...persistedResults,
            });

            const result = await executeAutomationStep(automationStep, context, {
              userId: automation.userId,
              automationRunId: runId,
            });

            return stringifyJson(result);
          },
        );

        stepResults[automationStep.key] = parseStepResultPayload(outputPayload);

        await step.do(`persist-step:${automationStep.key}`, NO_RETRY_STEP_CONFIG, async () => {
          await persistAutomationRunStepResults(runId, stepResults);
        });
      }

      await step.do("mark success", NO_RETRY_STEP_CONFIG, async () => {
        await markAutomationRunSuccess(runId, stepResults);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Automation run failed";

      await step.do("record failure", NO_RETRY_STEP_CONFIG, async () => {
        await markAutomationRunFailed(runId, message);
      });

      throw error;
    }
  }
}
