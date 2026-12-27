import * as Schema from "effect/Schema";

import { rowValueSchema } from "@clanki/contracts/ontology/types";

/** What `entity-queries.ts` and its process send each other. */
export const entityQuerySchema = Schema.Struct({
  file: Schema.String,
  sql: Schema.String,
  params: Schema.Array(rowValueSchema),
  /** The only ones that the query may read. */
  tables: Schema.Array(Schema.String),
  /** The most that the answer may have. */
  maxCharacters: Schema.Finite,
});

export const entityQueryAnswerSchema = Schema.Union([
  Schema.Struct({
    rows: Schema.Array(Schema.Record(Schema.String, rowValueSchema)),
    /** The ones that the query read. */
    tables: Schema.Array(Schema.String),
  }),
  Schema.Struct({ refusal: Schema.String }),
]);

export type EntityQuery = typeof entityQuerySchema.Type;
export type EntityQueryAnswer = typeof entityQueryAnswerSchema.Type;
