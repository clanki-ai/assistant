import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, LibsqlError } from "@libsql/client";

import { ensurePrivateDatabaseFile } from "./private-file.ts";

/** Long enough for whoever only checks the claim, such as `pnpm clanki link`. */
const CLAIM_TIMEOUT_MS = 1_000;
/** Long enough to not take another check for a server. */
const CHECK_TIMEOUT_MS = 100;

class DataDirectoryInUseError extends Error {
  override readonly name = "DataDirectoryInUseError";
}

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
 * An open write transaction, because the operating system drops it however the process dies. Nothing
 * may delete `server.lock`: a second server could then start on the same data.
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
