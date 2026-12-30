import * as Effect from "effect/Effect";

import type { ReportError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import type { OntologyEvent } from "@clanki/contracts/ontology/types";

import { matchesFilter } from "./filters.ts";
import { listEnabledAutomationsForTrigger } from "./registry.ts";
import { automationRunStatements } from "./runs.ts";

const findMatchingAutomations = Effect.fnUntraced(function* (event: OntologyEvent) {
  const { source, entity, type } = event;
  if (source.type === "system" || source.type === "automation") {
    return [];
  }

  const automations = yield* listEnabledAutomationsForTrigger(source.userId, entity, type);
  return automations.filter(
    ({ definition: { trigger } }) =>
      trigger.type !== "schedule" && matchesFilter(trigger.filter, event.row),
  );
});

export function subscribeAutomationsToRowEvents(onError: ReportError): void {
  subscribeToRowEvents("automations", (event) =>
    findMatchingAutomations(event).pipe(
      Effect.catchDefect((error) => {
        const { type, entity } = event;
        onError(error, { source: "automation_dispatch", type, entity });
        return Effect.succeed([]);
      }),
      Effect.map((matching) => ({
        getStatements: (db) =>
          matching.flatMap((automation) => automationRunStatements(db, automation, event)),
        topics: matching.map(({ id }) => topics.automationRuns(id)),
      })),
    ),
  );
}
