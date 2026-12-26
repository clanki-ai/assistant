import { join } from "node:path";

/**
 * Only right while this file runs from source. The built server contains a copy of it elsewhere, so
 * `bin/start.mjs` imports this one and passes the folder on.
 */
export const migrationsFolder = join(import.meta.dirname, "../drizzle");
