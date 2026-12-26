import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";

import * as schema from "./schema.ts";

const INTERNAL_TABLE_NAMES = new Set<string>(
  Object.values(schema).flatMap((value) => (is(value, SQLiteTable) ? [getTableName(value)] : [])),
);

/** True for the app's own tables and for names SQLite keeps to itself. */
export function isInternalTableName(name: string): boolean {
  return INTERNAL_TABLE_NAMES.has(name) || name.startsWith("sqlite_");
}
