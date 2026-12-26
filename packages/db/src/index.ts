import { openDatabase, type Database, type OpenDatabaseOptions } from "./client.ts";
import { prefixEntityTables } from "./entity-tables.ts";

export type { Database } from "./client.ts";

/**
 * The connection lives on `globalThis` because the dev server re-evaluates
 * modules on every change, while the database should stay open.
 */
const holder = globalThis as typeof globalThis & { clankiDatabase?: Promise<Database> };
let current: Database | undefined;

async function openWithEntityTables(options: OpenDatabaseOptions): Promise<Database> {
  const db = await openDatabase(options);
  try {
    // On this connection: after closing one of its own, the server misses what others write.
    await prefixEntityTables(db);
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

/** Opens the database once per process. Must finish before `getDb()` is used. */
export async function initDatabase(options: OpenDatabaseOptions): Promise<Database> {
  holder.clankiDatabase ??= openWithEntityTables(options);

  try {
    current = await holder.clankiDatabase;
    return current;
  } catch (error) {
    holder.clankiDatabase = undefined;
    throw error;
  }
}

export function getDb(): Database {
  if (!current) {
    throw new Error("The database is not open yet. Call initDatabase() first.");
  }
  return current;
}

export function closeDatabase(): void {
  current?.$client.close();
  current = undefined;
  holder.clankiDatabase = undefined;
}
