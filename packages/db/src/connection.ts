import { openDatabase, type Database, type OpenDatabaseOptions } from "./client.ts";

/** On `globalThis`, because the dev server evaluates modules again while the database stays open. */
const holder = globalThis as typeof globalThis & { clankiDatabase?: Promise<Database> | undefined };
let current: Database | undefined;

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

/** Private to this package, because a stop does not wait for its statements, as it does for `query()`. */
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
