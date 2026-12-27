import { join } from "node:path";

/** The build of the desktop app puts them in the same place, next to the folder of its bundle. */
export const migrationsFolder = join(import.meta.dirname, "../drizzle");
