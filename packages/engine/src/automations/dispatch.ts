import * as Effect from "effect/Effect";

import type { ReportError } from "@clanki/contracts/errors";
import type { Database } from "@clanki/db";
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

/** Looks up what the event triggers. The statements save a run, and the job that executes it, for each. */
const startMatchingAutomations = Effect.fnUntraced(function* (event: OntologyEvent) {
  const userId = getEventUserId(event.source);
  if (!userId) {
    return () => [];
  }

  const automations = yield* listEnabledAutomationsForTrigger(userId, event.entity, event.type);
  const matching = automations.filter(({ definition }) =>
    matchesFilter(definition.trigger.filter, event),
  );
  return (db: Database) =>
    matching.flatMap((automation) => automationRunStatements(db, automation, event));
});

/**
 * Lets row changes start automations. When looking them up fails, for example because
 * a stored definition is invalid, that is reported and the row is still saved.
 */
export function subscribeAutomationsToRowEvents(onError: ReportError): void {
  subscribeToRowEvents("automations", (event) =>
    startMatchingAutomations(event).pipe(
      Effect.catchDefect((error) => {
        const { type, entity } = event;
        onError(error, { source: "automation_dispatch", type, entity });
        return Effect.succeed(() => []);
      }),
    ),
  );
}
