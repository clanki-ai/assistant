import * as Effect from "effect/Effect";

import type { ReportError } from "@clanki/contracts/errors";
import type { Database } from "@clanki/db";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import type { OntologyEvent } from "@clanki/contracts/ontology/types";

import { matchesFilter } from "./filters.ts";
import { listEnabledAutomationsForTrigger } from "./registry.ts";
import { automationRunStatements } from "./runs.ts";

const startMatchingAutomations = Effect.fnUntraced(function* (event: OntologyEvent) {
  const { source, entity, type } = event;
  if (source.type === "system" || source.type === "automation") {
    return () => [];
  }

  const automations = yield* listEnabledAutomationsForTrigger(source.userId, entity, type);
  const matching = automations.filter(
    ({ definition: { trigger } }) =>
      trigger.type !== "schedule" && matchesFilter(trigger.filter, event),
  );
  return (db: Database) =>
    matching.flatMap((automation) => automationRunStatements(db, automation, event));
});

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
