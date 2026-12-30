import type { AutomationDefinition } from "@clanki/contracts/automations/types";
import { addDays, getDay, getTimeZone, parseRelativeDay } from "@clanki/contracts/dates";

/** The day of a run, and the time zone in which its days begin and end. */
export type Today = { day: string; timeZone: string };

/** `at` is the time in the schedule, or that of the event. */
export function findToday(trigger: AutomationDefinition["trigger"], at: string): Today {
  const timeZone = trigger.type === "schedule" ? trigger.timeZone : getTimeZone();
  return { day: getDay(Date.parse(at), timeZone), timeZone };
}

/** Null when it is not a relative day. */
export function resolveRelativeDay(value: unknown, today: Today): string | null {
  const days = typeof value === "string" ? parseRelativeDay(value) : null;
  return days === null ? null : addDays(today.day, days);
}
