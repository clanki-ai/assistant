import * as Effect from "effect/Effect";

import type { RowValues } from "@clanki/contracts/ontology/types";
import { queryEntityTables } from "@clanki/db/entity-queries";
import { entityTableName } from "@clanki/db/entity-tables";
import { ontologyEntities } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

/** Runs the SQL of an app or of the AI, which may read the rows of every entity. */
export const runEntityQuery = Effect.fnUntraced(function* (input: {
  sql: string;
  params: ReadonlyArray<RowValues[string]>;
}) {
  const entities = yield* query((db) =>
    db.select({ name: ontologyEntities.name }).from(ontologyEntities),
  );
  const names = new Map(entities.map(({ name }) => [entityTableName(name), name]));
  const { rows, tables } = yield* queryEntityTables({ ...input, tables: [...names.keys()] });
  return { rows, entities: tables.map((table) => names.get(table) ?? table) };
});
