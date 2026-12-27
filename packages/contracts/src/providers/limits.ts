import * as Schema from "effect/Schema";

export const usageLimitSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** From 0 to 100. */
  usedPercent: Schema.Finite,
  startedAt: Schema.optionalKey(Schema.DateFromString),
  resetsAt: Schema.optionalKey(Schema.DateFromString),
});

export type UsageLimit = typeof usageLimitSchema.Type;
