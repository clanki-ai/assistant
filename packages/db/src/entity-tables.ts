/** Keeps entities apart from the tables of Clanki and SQLite, which may not start with this. */
const PREFIX = "entity_";

export function entityTableName(entityName: string): string {
  return `${PREFIX}${entityName}`;
}
