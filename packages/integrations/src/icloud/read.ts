import { expandRecurringEvent, sync, type VEvent } from "node-ical";

const DAY_MS = 24 * 60 * 60_000;
const DAYS_BACK = 30;
const DAYS_AHEAD = 365;

export type EventRow = {
  title: string | null;
  starts_at: number;
  ends_at: number;
  is_all_day: boolean;
  location: string | null;
  description: string | null;
};

export type CalendarContent = {
  /** By an ID that stays the same when the event is moved. */
  events: Map<string, EventRow>;
  unreadable: number;
};

/** The time that events are read for. */
export const getPeriod = (now: number) => ({
  from: new Date(now - DAYS_BACK * DAY_MS),
  to: new Date(now + DAYS_AHEAD * DAY_MS),
});

type Text = string | { val: string } | undefined;

function toText(text: Text): string | null {
  const value = (typeof text === "object" ? text.val : text)?.trim();
  return value === "" ? null : (value ?? null);
}

const isDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());

/** Whole days have no time zone, so their ID must not change with that of the computer. */
function toOccurrenceId(date: Date, isAllDay: boolean): string {
  return isAllDay
    ? [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-")
    : date.toISOString();
}

function* readEvent(event: VEvent, from: Date, to: Date): Generator<[string, EventRow]> {
  const isAllDaySeries = event.datetype === "date";
  for (const occurrence of expandRecurringEvent(event, { from, to, expandOngoing: true })) {
    const { start, end, isFullDay, event: details } = occurrence;
    if (toText(event.status) === "CANCELLED" || toText(details.status) === "CANCELLED") {
      continue;
    }
    const original = isDate(details.recurrenceid) ? details.recurrenceid : start;
    const isSingle = !event.rrule && !isDate(event.recurrenceid);
    const id = isSingle ? event.uid : `${event.uid}/${toOccurrenceId(original, isAllDaySeries)}`;
    yield [
      id,
      {
        title: toText(details.summary),
        starts_at: start.getTime(),
        ends_at: end.getTime(),
        is_all_day: isFullDay,
        location: toText(details.location),
        description: toText(details.description),
      },
    ];
  }
}

/** Each text is an event with all its changed times, as the server stores it. */
export function readEvents(texts: readonly string[], now: number): CalendarContent {
  const { from, to } = getPeriod(now);
  const events = new Map<string, EventRow>();
  let unreadable = 0;
  const components = texts.flatMap((text) => Object.values(sync.parseICS(text)));
  for (const component of components) {
    if (component?.type !== "VEVENT") {
      continue;
    }
    // Who is invited to only some times of a repeating event does not get the event itself.
    const isInvitedToSome = isDate(component.recurrenceid);
    const found = isInvitedToSome
      ? new Set(Object.values(component.recurrences ?? {}))
      : [component];
    for (const event of found) {
      try {
        if (!isDate(event.start)) {
          throw new TypeError("The event has no start");
        }
        for (const [id, row] of readEvent(event, from, to)) {
          events.set(id, row);
        }
      } catch {
        // One strange event must not hold up the others. The user sees how many there are.
        unreadable += 1;
      }
    }
  }
  return { events, unreadable };
}
