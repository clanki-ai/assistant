import * as Schema from "effect/Schema";

import { rowValueSchema } from "../ontology/types.ts";
import { nonEmptyStringSchema, recordOf, withDefault } from "../schema.ts";

/** `sql` is one statement for SQLite. `params` are the values for its `?`, in their order. */
export const appQuerySchema = Schema.Struct({
  sql: nonEmptyStringSchema,
  params: withDefault(Schema.Array(rowValueSchema), []),
});

export const appQueryAnswerSchema = Schema.Struct({
  rows: Schema.Array(recordOf(rowValueSchema)),
  /** The names of the entities that the query read. When one changes, the rows can be others. */
  entities: Schema.Array(Schema.String),
});

export type AppQuery = typeof appQuerySchema.Encoded;
