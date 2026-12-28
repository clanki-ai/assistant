import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, positiveIntSchema } from "../schema.ts";

/** Looks like a connected server to the AI and to automations, but Clanki does the work itself. */
export const ICLOUD_SERVICE = { id: "icloud", name: "iCloud", host: "icloud.com" } as const;

/** No tool of a connected server can have such a name, because `packages/mcp` keeps the prefix free. */
export const ICLOUD_PREFIX = "icloud";

/** On the clock of the time zone. For whole days both are dates, and `end` is the day after the last. */
const whenSchema = Schema.Struct({
  start: nonEmptyStringSchema,
  end: nonEmptyStringSchema,
  isWholeDays: Schema.Boolean,
  timeZone: nonEmptyStringSchema,
});

const textSchema = Schema.NullOr(Schema.String);

/** What the user approves, and exactly what then happens. */
export const addEventPlanSchema = Schema.Struct({
  calendar: Schema.String,
  title: Schema.String,
  when: whenSchema,
  location: textSchema,
  notes: textSchema,
});

const plannedEventFields = {
  /** The row in the table of events. */
  event: positiveIntSchema,
  calendar: Schema.String,
  /** Of the event as the user saw it, so that a later change by someone else is not overwritten. */
  version: Schema.String,
  repeats: Schema.Boolean,
  before: Schema.Struct({
    title: textSchema,
    when: whenSchema,
    location: textSchema,
    notes: textSchema,
  }),
};

export const changeEventPlanSchema = Schema.Struct({
  ...plannedEventFields,
  /** Only what changes. */
  after: Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    when: Schema.optionalKey(whenSchema),
    location: Schema.optionalKey(textSchema),
    notes: Schema.optionalKey(textSchema),
  }),
});

export const deleteEventPlanSchema = Schema.Struct(plannedEventFields);

export type EventWhen = typeof whenSchema.Type;
export type AddEventPlan = typeof addEventPlanSchema.Type;
export type ChangeEventPlan = typeof changeEventPlanSchema.Type;
export type DeleteEventPlan = typeof deleteEventPlanSchema.Type;
