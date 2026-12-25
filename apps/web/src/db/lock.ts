import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, LibsqlError } from "@libsql/client";

import { ensurePrivateDatabaseFile } from "./private-file.ts";

/**
 * Claims a data directory for this process and returns a function that gives it
 * back. The claim is an open write transaction on a separate SQLite file: the
 * operating system drops it when the process dies, however that happens.
 *
 * The claim belongs to the file, not its name. Deleting `server.lock` while a server
 * runs lets a second one start on the same data, so nothing may clean it up.
 */
export async function lockDataDirectory(directory: string): Promise<() => void> {
  const file = resolve(directory, "server.lock");
  ensurePrivateDatabaseFile(file);

  const client = createClient({ url: pathToFileURL(file).href, timeout: 0 });
  try {
    const transaction = await client.transaction("write");
    return () => {
      transaction.close();
      client.close();
    };
  } catch (error) {
    client.close();
    if (error instanceof LibsqlError && error.code.startsWith("SQLITE_BUSY")) {
      throw new Error(
        `Another Clanki, the desktop app or a server, is using the data in ${directory}. Stop it first, or set CLANKI_HOME or DATA_DIR to use another folder.`,
        { cause: error },
      );
    }
    throw error;
  }
}
