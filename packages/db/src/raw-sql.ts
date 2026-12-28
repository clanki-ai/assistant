/** Keeps entities apart from the tables of Clanki and SQLite, which may not start with this. */
const PREFIX = "entity_";

/** How SQL of an app or the AI calls an entity. A new entity also gets a table with this name. */
export function entityNameInSql(entityName: string): string {
  return `${PREFIX}${entityName}`;
}

export function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Nothing checks the type. Use Drizzle's own queries where they can express it: those infer it. */
export function trustRows<Row>(rows: unknown[]): Row[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one place that trusts raw SQL
  return rows as Row[];
}
