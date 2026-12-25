import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, LibsqlError } from "@libsql/client";

import { ensurePrivateDatabaseFile } from "./private-file.ts";

/** How long a server waits for whoever only checks the claim, such as `pnpm clanki link`. */
const CLAIM_TIMEOUT_MS = 1_000;
/** Shorter, but enough to not take another check for a server. */
const CHECK_TIMEOUT_MS = 100;

class DataDirectoryInUseError extends Error {
  override readonly name = "DataDirectoryInUseError";
}

/** Whether a server is using the data directory. Claims it for a moment when none is. */
export async function isDataDirectoryInUse(directory: string): Promise<boolean> {
  try {
    (await lockDataDirectory(directory, CHECK_TIMEOUT_MS))();
    return false;
  } catch (error) {
    if (error instanceof DataDirectoryInUseError) {
      return true;
    }
    throw error;
  }
}

/**
 * Claims a data directory for this process and returns a function that gives it
 * back. The claim is an open write transaction on a separate SQLite file: the
 * operating system drops it when the process dies, however that happens.
 *
 * The claim belongs to the file, not its name. Deleting `server.lock` while a server
 * runs lets a second one start on the same data, so nothing may clean it up.
 */
export async function lockDataDirectory(
  directory: string,
  timeout = CLAIM_TIMEOUT_MS,
): Promise<() => void> {
  const file = resolve(directory, "server.lock");
  ensurePrivateDatabaseFile(file);

  const client = createClient({ url: pathToFileURL(file).href, timeout });
  try {
    const transaction = await client.transaction("write");
    return () => {
      transaction.close();
      client.close();
    };
  } catch (error) {
    client.close();
    if (error instanceof LibsqlError && error.code.startsWith("SQLITE_BUSY")) {
      throw new DataDirectoryInUseError(
        `Another Clanki, the desktop app or a server, is using the data in ${directory}. Stop it first, or set CLANKI_HOME or DATA_DIR to use another folder.`,
        { cause: error },
      );
    }
    throw error;
  }
}
