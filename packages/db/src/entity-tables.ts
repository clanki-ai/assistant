/** No table or index of Clanki itself may start with this. A test checks that. */
const PREFIX = "entity_";

/**
 * The table that holds the rows of an entity. All SQL for one must get the name here. The prefix
 * keeps entities apart from the tables of Clanki and SQLite, whatever the user calls them.
 */
export function entityTableName(entityName: string): string {
  return `${PREFIX}${entityName}`;
}
