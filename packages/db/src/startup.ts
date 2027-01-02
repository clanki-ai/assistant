/** For what starts and stops Clanki. Everything else uses `query()` of `service.ts`. */
import { join } from "node:path";

export { connectDatabase, openLibraryDatabase } from "./client.ts";
export { closeDatabase, initDatabase } from "./connection.ts";
export { isDataDirectoryInUse, lockDataDirectory } from "./lock.ts";
export { ensurePrivateDirectory } from "./private-file.ts";

/** The build of an installed server puts them in the same place, next to the folder of its bundle. */
export const migrationsFolder = join(import.meta.dirname, "../drizzle");
