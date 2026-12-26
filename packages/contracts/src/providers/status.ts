import * as Schema from "effect/Schema";

/** The vendor's program on this machine, for vendors that have one. */
const programSchema = Schema.Struct({ name: Schema.String, version: Schema.String });

const problemFields = {
  /** What is wrong and what to do about it, in words for the user. */
  message: Schema.String,
  program: Schema.optionalKey(programSchema),
};

/** How a provider is doing on the machine that runs this, for every vendor. */
export const providerStatusSchema = Schema.Union([
  Schema.Struct({
    state: Schema.Literal("ready"),
    program: Schema.optionalKey(programSchema),
    /** The kind of login, in the vendor's own words. */
    login: Schema.optionalKey(Schema.String),
    /** Only what the vendor reports for display. */
    account: Schema.optionalKey(Schema.String),
    expiresAt: Schema.optionalKey(Schema.DateFromString),
  }),
  Schema.Struct({ state: Schema.Literal("signed-out"), ...problemFields }),
  /** It cannot run here: its program is missing or not supported. */
  Schema.Struct({ state: Schema.Literal("unavailable"), ...problemFields }),
  /** It did not answer in time, or something unexpected went wrong. */
  Schema.Struct({ state: Schema.Literal("unknown"), ...problemFields }),
]);

export type ProviderStatus = typeof providerStatusSchema.Type;
