import { openDatabase, type Database, type OpenDatabaseOptions } from "./client.ts";

export type { Database } from "./client.ts";

/**
 * The connection lives on `globalThis` because the dev server re-evaluates
 * modules on every change, while the database should stay open.
 */
const holder = globalThis as typeof globalThis & { clankiDatabase?: Promise<Database> | undefined };
let current: Database | undefined;

/** Opens the database once per process. Must finish before `getDb()` is used. */
export async function initDatabase(options: OpenDatabaseOptions): Promise<Database> {
  holder.clankiDatabase ??= openDatabase(options);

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
