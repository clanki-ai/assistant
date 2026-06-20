import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";

import { executeAutomationDefinition } from "./executor.ts";
import { getAutomationByIdForExecution } from "./registry.ts";
import {
  getAutomationRunById,
  isTerminalRunStatus,
  markAutomationRunFailed,
  markAutomationRunRunning,
  markAutomationRunSuccess,
} from "./runs.ts";
import type { RunContext } from "./types.ts";

type AutomationWorkflowParams = {
  runId: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toSerializableRecord(value: Record<string, unknown>): Record<string, unknown> {
  const serialized: unknown = JSON.parse(JSON.stringify(value));
  return isRecord(serialized) ? serialized : {};
}

export class AutomationRunWorkflow extends WorkflowEntrypoint<
  CloudflareEnv,
  AutomationWorkflowParams
> {
  async run(event: WorkflowEvent<AutomationWorkflowParams>, step: WorkflowStep) {
    const { runId } = event.payload;

    const shouldSkip = await step.do("load run", async () => {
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
      await step.do("execute automation", async () => {
        const run = await getAutomationRunById(runId);
        if (!run) {
          throw new Error(`Automation run ${runId} not found`);
        }

        const automation = await getAutomationByIdForExecution(run.automationId);
        if (!automation) {
          throw new Error(`Automation ${run.automationId} not found`);
        }

        const context: RunContext = {
          trigger: run.triggerSnapshot,
          steps: {},
        };

        const stepResults = await executeAutomationDefinition(run.definitionSnapshot, context, {
          userId: automation.userId,
          automationRunId: runId,
        });

        await markAutomationRunSuccess(runId, toSerializableRecord(stepResults));
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Automation run failed";

      await step.do("record failure", async () => {
        await markAutomationRunFailed(runId, message);
      });

      throw error;
    }
  }
}
