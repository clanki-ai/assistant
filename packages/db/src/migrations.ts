import { join } from "node:path";

/**
 * Only right while this file runs from source. A server in a bundle has to pass its own folder on.
 */
export const migrationsFolder = join(import.meta.dirname, "../drizzle");
