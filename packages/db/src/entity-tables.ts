import { sql } from "drizzle-orm";

import { log } from "@clanki/contracts/log";

import type { Database } from "./client.ts";
import { quoteIdentifier } from "./identifiers.ts";

/** No table or index of Clanki itself may start with this. A test checks that. */
const PREFIX = "entity_";

/**
 * The table that holds the rows of an entity. All SQL for one must get the name here. The prefix
 * keeps entities apart from the tables of Clanki and SQLite, whatever the user calls them.
 */
export function entityTableName(entityName: string): string {
  return `${PREFIX}${entityName}`;
}

/**
 * Before the prefix, the table of an entity had the name of the entity. This renames the tables
 * that still do, all or none. It is not an SQL migration, because SQL cannot look up the names of
 * the tables it renames. SQLite itself updates what refers to a table: links, indexes, triggers and
 * the last row id.
 */
export async function prefixEntityTables(db: Database): Promise<void> {
  const tables = new Set(
    (await db.all<{ name: string }>(sql`SELECT name FROM sqlite_schema WHERE type = 'table'`)).map(
      ({ name }) => name,
    ),
  );

  // The longest first: an entity `entity_film` must make way for the table of `film`.
  const entities = await db.all<{ name: string }>(
    sql`SELECT name FROM ontology_entities ORDER BY length(name) DESC`,
  );
  const renames = entities.flatMap(({ name }) => {
    const table = entityTableName(name);
    // With the prefix in place, a table called `name` is not the entity's but one of Clanki.
    if (tables.has(table) || !tables.has(name)) {
      return [];
    }
    tables.delete(name);
    tables.add(table);
    return [
      db.run(sql.raw(`ALTER TABLE ${quoteIdentifier(name)} RENAME TO ${quoteIdentifier(table)}`)),
    ];
  });

  const [first, ...rest] = renames;
  if (renames.length > 0) {
    await db.batch([first, ...rest]);
    log.info(`Gave the tables of ${renames.length} entities their new name`);
  }
}
