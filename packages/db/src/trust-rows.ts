/**
 * Names the type of the rows that raw SQL returned. Nothing checks it, so the caller must know that
 * the query returns this. Use Drizzle's own queries where they can express it: those infer the type.
 */
export function trustRows<Row>(rows: unknown[]): Row[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one place that trusts raw SQL
  return rows as Row[];
}
