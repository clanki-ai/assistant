import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { ReportError } from "@clanki/contracts/errors";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import type { OntologyEvent, OntologyEventSource } from "@clanki/contracts/ontology/types";

import { matchesFilter } from "./filters.ts";
import { listEnabledAutomationsForTrigger } from "./registry.ts";
import { automationRunStatements } from "./runs.ts";

function getEventUserId(source: OntologyEventSource): string | null {
  // Rows written by an automation never trigger further automations.
  if (source.type === "system" || source.type === "automation") {
    return null;
  }
  return source.userId;
}

/** Builds a run, and the job that executes it, for every automation the event triggers. */
async function startMatchingAutomations(event: OntologyEvent): Promise<Array<BatchItem<"sqlite">>> {
  const userId = getEventUserId(event.source);
  if (!userId) {
    return [];
  }

  const automations = await listEnabledAutomationsForTrigger(userId, event.entity, event.type);
  return automations
    .filter(({ definition }) => matchesFilter(definition.trigger.filter, event))
    .flatMap((automation) => automationRunStatements(automation, event));
}

/**
 * Lets row changes start automations. When looking them up fails, for example because
 * a stored definition is invalid, that is reported and the row is still saved.
 */
export function subscribeAutomationsToRowEvents(onError: ReportError): void {
  subscribeToRowEvents("automations", (event) =>
    Effect.promise(() => startMatchingAutomations(event)).pipe(
      Effect.catchDefect((error) => {
        onError(error, {
          source: "automation_dispatch",
          type: event.type,
          entity: event.entity,
        });
        return Effect.succeed([]);
      }),
      Effect.map((statements) => () => statements),
    ),
  );
}
