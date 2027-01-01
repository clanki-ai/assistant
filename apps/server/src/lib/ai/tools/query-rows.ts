import { appQuerySchema } from "@clanki/contracts/apps/query";
import { AppError } from "@clanki/contracts/errors";
import { toToolInput } from "@clanki/contracts/tool-input";
import { listEntities } from "@clanki/ontology/entities";
import { runEntityQuery } from "@clanki/ontology/entity-query";
import * as Effect from "effect/Effect";

import { defineTool } from "#/lib/agent-tools/define.ts";
import { untilAborted } from "#/lib/agent-tools/until-aborted.ts";

class QueryStopped extends AppError {
  readonly _tag = "QueryStopped";

  constructor() {
    super("The query was stopped, because the answer was stopped.", "query_stopped", 409);
  }
}

const describe = (source: string) => `Read rows of the user's tables with SQL. This changes nothing.

- sql: one SELECT for SQLite, which can join, group and search. params: an array with the value for each ? in it.
- The table of an entity is named "entity_" and then the name of the entity, such as entity_parcel for parcel. Its columns have the names that ${source}, and there is always an id. No other tables exist for it.
- A boolean is 1 or 0, a date is text such as 2026-12-30, and a datetime is milliseconds since 1970 (UTC). An empty value is null, unless the column is required.
- A query may take 5 seconds and give 5,000 rows, and a long answer is cut off after about 38,000 characters. So name the columns you need instead of *, leave out long texts such as the body of a mail unless you need them, and filter, group and limit in SQL.`;

const defineQueryTool = (description: string, allowed?: readonly string[]) =>
  defineTool({
    name: "query_rows",
    description,
    inputSchema: toToolInput(appQuerySchema),
    run: (input, turnEnd) =>
      untilAborted(
        turnEnd,
        Effect.map(runEntityQuery(input, "everything", allowed), ({ rows }) => rows),
        () => new QueryStopped(),
      ),
  });

/** For a chat, which may read all entities. */
export const queryRowsTool = defineQueryTool(describe("list_entities gives"));

/**
 * Reads only the entities in `tables`. Their columns are for the prompt, because a description of a
 * tool can be cut off.
 */
export const createLookupTool = Effect.fnUntraced(function* (tables: readonly string[]) {
  const entities = (yield* listEntities()).filter(({ name }) => tables.includes(name));
  const described = entities.map(({ name, description, columns }) => ({
    name,
    description,
    columns: columns.map((column) => ({
      name: column.name,
      type: column.type,
      description: column.description,
    })),
  }));
  return { tool: defineQueryTool(describe("the instructions give"), tables), described };
});
