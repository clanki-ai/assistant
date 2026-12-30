import * as Schema from "effect/Schema";

import { rowValueSchema } from "@clanki/contracts/ontology/types";

/** What `entity-queries.ts` and its process send each other. */
export const entityQuerySchema = Schema.Struct({
  file: Schema.String,
  sql: Schema.String,
  params: Schema.Array(rowValueSchema),
  /** The only ones that exist for the query, which knows their names and not their tables. */
  entities: Schema.Array(Schema.Struct({ name: Schema.String, tableName: Schema.String })),
  maxCharacters: Schema.Finite,
  /** For "localtime" in the query. The user can change it while the process runs. */
  timeZone: Schema.String,
});

export const entityQueryAnswerSchema = Schema.Union([
  Schema.Struct({
    rows: Schema.Array(Schema.Record(Schema.String, rowValueSchema)),
    /** The names of the ones that the query read. */
    entities: Schema.Array(Schema.String),
  }),
  Schema.Struct({ refusal: Schema.String }),
]);

export type EntityQuery = typeof entityQuerySchema.Type;
export type EntityQueryAnswer = typeof entityQueryAnswerSchema.Type;
