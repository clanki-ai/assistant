import * as Cron from "effect/Cron";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import type { AutomationDefinition, ScheduleTrigger } from "@clanki/contracts/automations/types";

import { InvalidAutomation } from "./errors.ts";

const MINUTE_MS = 60_000;

const parse = ({ cron, timeZone }: ScheduleTrigger) => Cron.parseUnsafe(cron, timeZone);

export function nextRunTime({ trigger }: AutomationDefinition, after: Date): Date | null {
  return trigger.type === "schedule" ? Cron.next(parse(trigger), after) : null;
}

export function latestRunTime(trigger: ScheduleTrigger, now: Date): Date {
  // `prev` leaves out the time it gets, and a schedule can be due in this very minute.
  const nextMinute = (Math.floor(now.getTime() / MINUTE_MS) + 1) * MINUTE_MS;
  return Cron.prev(parse(trigger), new Date(nextMinute));
}

const refuse = (message: string) => Effect.fail(new InvalidAutomation(message));

export const validateSchedule = Effect.fnUntraced(function* (trigger: ScheduleTrigger) {
  const { cron, timeZone } = trigger;
  // The parser also takes a field for seconds, which would allow a run every second.
  if (cron.trim().split(/\s+/).length !== 5) {
    return yield* refuse(
      `Cron expression "${cron}" must have 5 fields: minute, hour, day of the month, month and day of the week`,
    );
  }
  const parsed = Cron.parse(cron);
  if (Result.isFailure(parsed)) {
    return yield* refuse(`Invalid cron expression "${cron}": ${parsed.failure.message}`);
  }
  if (Result.isFailure(Cron.parse(cron, timeZone))) {
    return yield* refuse(`Unknown time zone "${timeZone}". Use a name such as "Europe/Amsterdam"`);
  }
  yield* Effect.try({
    try: () => Cron.next(parse(trigger), new Date()),
    catch: () => new InvalidAutomation(`Cron expression "${cron}" never happens`),
  });
});
