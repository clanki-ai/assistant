/** Nothing checks the type. Use Drizzle's own queries where they can express it: those infer it. */
export function trustRows<Row>(rows: unknown[]): Row[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one place that trusts raw SQL
  return rows as Row[];
}
