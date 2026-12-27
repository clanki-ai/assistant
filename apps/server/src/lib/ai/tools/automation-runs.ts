import type { SearchAutomationRunsInput, TriggerEvent } from "@clanki/contracts/automations/types";
import { requireAutomation } from "@clanki/engine/automations/registry";
import { searchAutomationRuns } from "@clanki/engine/automations/runs";
import * as Effect from "effect/Effect";

const MAX_TEXT_LENGTH = 300;

/** A single mail in a result would leave no room for the other runs. */
function shorten(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > MAX_TEXT_LENGTH
      ? `${value.slice(0, MAX_TEXT_LENGTH)}… [${value.length - MAX_TEXT_LENGTH} more characters]`
      : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => shorten(item));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([name, field]) => [name, shorten(field)]));
  }
  return value;
}

/** Names the row and leaves out what it held, because that can be a whole mail. */
const describeTrigger = (event: TriggerEvent) =>
  event.type === "schedule"
    ? { type: event.type, scheduledAt: event.scheduledAt }
    : { type: event.type, entity: event.entity, rowId: event.rowId };

export const describeAutomationRuns = Effect.fnUntraced(function* (
  userId: string,
  search: SearchAutomationRunsInput,
) {
  if (search.automationId !== undefined) {
    // Without this, one that does not exist looks like one that never ran.
    yield* requireAutomation(search.automationId, userId);
  }
  const runs = yield* searchAutomationRuns(userId, search);
  return runs.map(
    ({ id, automationId, automationName, status, startedAt, finishedAt, error, ...run }) => ({
      id,
      automationId,
      automationName,
      status,
      startedAt,
      finishedAt,
      trigger: describeTrigger(run.triggerSnapshot),
      error,
      stepResults: shorten(run.stepResults),
    }),
  );
});
