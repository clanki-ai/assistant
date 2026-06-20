import { env } from "cloudflare:workers";

import { matchesFilter } from "./filters.ts";
import { listEnabledAutomationsForTrigger } from "./registry.ts";
import {
  createAutomationRunRecord,
  markAutomationRunWorkflowInstance,
} from "./runs.ts";
import type { OntologyEvent, OntologyEventSource } from "./types.ts";

function getEventUserId(source: OntologyEventSource): string | null {
  if (source.type === "system") {
    return null;
  }
  return source.userId;
}

function shouldSkipAutomationDispatch(source: OntologyEventSource): boolean {
  return source.type === "automation";
}

async function triggerAutomationWorkflow(runId: number): Promise<void> {
  try {
    const instance = await env.AUTOMATION_RUN.create({
      id: `run-${runId}`,
      params: { runId },
    });

    await markAutomationRunWorkflowInstance(runId, instance.id);
  } catch (error) {
    console.warn("AUTOMATION_RUN workflow could not be started; run left pending", {
      runId,
      error,
    });
  }
}

async function processEvent(event: OntologyEvent): Promise<void> {
  if (shouldSkipAutomationDispatch(event.source)) {
    return;
  }

  const userId = getEventUserId(event.source);
  if (!userId) {
    return;
  }

  const automations = await listEnabledAutomationsForTrigger(userId, event.entity, event.type);

  for (const automation of automations) {
    if (!matchesFilter(automation.definition.trigger.filter, event)) {
      continue;
    }

    const run = await createAutomationRunRecord(automation, event);
    if (!run) {
      continue;
    }

    try {
      await triggerAutomationWorkflow(run.id);
    } catch (error) {
      console.error("Failed to trigger automation workflow", {
        automationId: automation.id,
        runId: run.id,
        error,
      });
    }
  }
}

export async function dispatchOntologyEvents(events: OntologyEvent[]): Promise<void> {
  for (const event of events) {
    await processEvent(event);
  }
}
