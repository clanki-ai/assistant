import * as Schema from "effect/Schema";

import {
  nonEmptyStringSchema,
  positiveIntSchema,
  strictStruct,
  trimmed,
} from "@clanki/contracts/schema";

const timeSchema = Schema.Union([
  Schema.String.check(
    Schema.isPattern(
      /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/,
    ),
  ),
  Schema.Int,
]);

const start = timeSchema.annotate({
  description:
    "2026-01-31T09:00 is the time on the clock in time_zone, and 2026-01-31 a whole day. Also takes starts_at of a row, as text or as a number",
});
const end = timeSchema.annotate({
  description:
    "Like start. For whole days it is the day after the last day. When left out, a new event takes an hour or one day, and one that exists keeps its length",
});
const wholeDays = Schema.Union([Schema.Boolean, Schema.Literals([0, 1])]).annotate({
  description:
    "Only needed when start is starts_at of a row. Takes a number as in is_all_day of a row too",
});
const timeZone = nonEmptyStringSchema.annotate({
  description:
    "Such as Europe/Amsterdam. When left out, that of the computer that runs Clanki, which is also that of whole days",
});
const title = trimmed({ minLength: 1, maxLength: 1000 });
const text = trimmed({ maxLength: 20_000 });

const event = positiveIntSchema.annotate({
  description:
    "The id of a row in the table of events. For a repeating event, that of any of its times",
});

/** Strict, so that the AI hears that there are no guests instead of believing that it added them. */
export const createAddEventInput = (calendars: readonly string[]) =>
  strictStruct({
    calendar: Schema.Literals(calendars),
    title,
    start,
    end: Schema.optionalKey(end),
    whole_days: Schema.optionalKey(wholeDays),
    time_zone: Schema.optionalKey(timeZone),
    location: Schema.optionalKey(text),
    notes: Schema.optionalKey(text),
  });

export const changeEventInput = strictStruct({
  event,
  title: Schema.optionalKey(title),
  start: Schema.optionalKey(start),
  end: Schema.optionalKey(end),
  whole_days: Schema.optionalKey(wholeDays),
  time_zone: Schema.optionalKey(timeZone),
  location: Schema.optionalKey(text),
  notes: Schema.optionalKey(text),
});

export const deleteEventInput = strictStruct({ event });

export type AddEventInput = ReturnType<typeof createAddEventInput>["Type"];
export type ChangeEventInput = typeof changeEventInput.Type;
