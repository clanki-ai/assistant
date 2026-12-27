import * as Schema from "effect/Schema";

const programSchema = Schema.Struct({ name: Schema.String, version: Schema.String });

const problemFields = {
  message: Schema.String,
  program: Schema.optionalKey(programSchema),
};

export const providerStatusSchema = Schema.Union([
  Schema.Struct({
    state: Schema.Literal("ready"),
    program: Schema.optionalKey(programSchema),
    login: Schema.optionalKey(Schema.String),
    account: Schema.optionalKey(Schema.String),
    expiresAt: Schema.optionalKey(Schema.DateFromString),
  }),
  Schema.Struct({ state: Schema.Literal("signed-out"), ...problemFields }),
  Schema.Struct({ state: Schema.Literal("unavailable"), ...problemFields }),
  Schema.Struct({ state: Schema.Literal("unknown"), ...problemFields }),
]);

export type ProviderStatus = typeof providerStatusSchema.Type;
