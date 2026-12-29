import * as Schema from "effect/Schema";

import { rowValueSchema } from "../ontology/types.ts";
import { nonEmptyStringSchema, recordOf, withDefault } from "../schema.ts";

import { appSlugSchema } from "./types.ts";

/** `sql` is one statement for SQLite. `params` are the values for its `?`, in their order. */
export const appQuerySchema = Schema.Struct({
  sql: nonEmptyStringSchema,
  params: withDefault(Schema.Array(rowValueSchema), []),
});

/** `app` comes from what shows the page, never from the page itself. */
export const appQueryRequestSchema = Schema.Struct({
  ...appQuerySchema.fields,
  app: appSlugSchema,
});

export const appQueryAnswerSchema = Schema.Struct({
  rows: Schema.Array(recordOf(rowValueSchema)),
  /** The names of the entities that the query read. When one changes, the rows can be others. */
  entities: Schema.Array(Schema.String),
});

export type AppQueryRequest = typeof appQueryRequestSchema.Encoded;
