import { matchesFilter } from "./filters.ts";
import { listEnabledAutomationsForTrigger } from "./registry.ts";
import { createAutomationRun } from "./runs.ts";
import type { OntologyEvent, OntologyEventSource } from "./types.ts";

function getEventUserId(source: OntologyEventSource): string | null {
  // Rows written by an automation never trigger further automations.
  if (source.type === "system" || source.type === "automation") {
    return null;
  }
  return source.userId;
}

/** Stores a run, and the job that executes it, for every automation the event triggers. */
export async function dispatchOntologyEvent(event: OntologyEvent): Promise<void> {
  const userId = getEventUserId(event.source);
  if (!userId) {
    return;
  }

  const automations = await listEnabledAutomationsForTrigger(userId, event.entity, event.type);

  for (const automation of automations) {
    if (matchesFilter(automation.definition.trigger.filter, event)) {
      await createAutomationRun(automation, event);
    }
  }
}
