import * as Schema from "effect/Schema";

import { nonEmptyStringSchema } from "../schema.ts";

export const modelChoiceSchema = Schema.Struct({
  provider: Schema.String,
  /** Without one, the provider uses its own default. */
  model: Schema.NullOr(nonEmptyStringSchema),
});

export type ModelChoice = typeof modelChoiceSchema.Type;
