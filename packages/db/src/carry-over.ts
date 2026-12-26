import { existsSync, renameSync } from "node:fs";
import { basename, dirname } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient } from "@libsql/client";

import { log } from "@clanki/contracts/log";

/** SQLite finds these by the name of the database, so they must never end up next to another one. */
const COMPANIONS = ["-wal", "-shm", "-journal"];

const findFiles = (file: string, suffixes: string[]) =>
  suffixes.map((suffix) => file + suffix).filter((path) => existsSync(path));

/**
 * Gives a database that was stored under an old name its new one. Only for the process that has
 * claimed the data directory.
 *
 * Everything still in the write-ahead log is first moved into the database itself. The rename is
 * then a single step, so a crash leaves the data complete under one of the two names.
 */
export async function carryOverDatabase(oldFile: string, newFile: string): Promise<void> {
  if (!existsSync(oldFile)) {
    return;
  }
  const present = findFiles(newFile, ["", ...COMPANIONS]).map((path) => basename(path));
  if (present.length > 0) {
    throw new Error(
      `${dirname(newFile)} contains both ${basename(oldFile)}, the old name of the database, and ${present.join(", ")}. Clanki changed neither. Move the one you do not need to another folder, together with its -wal and -shm files, and start again.`,
    );
  }

  await foldIntoOneFile(oldFile);
  renameSync(oldFile, newFile);
  log.info(`Renamed the database ${oldFile} to ${basename(newFile)}`);
}

async function foldIntoOneFile(file: string): Promise<void> {
  const client = createClient({ url: pathToFileURL(file).href, timeout: 0 });
  try {
    // Reading first makes SQLite finish or undo what a crash interrupted.
    await client.execute("SELECT count(*) FROM sqlite_schema");
    await client.execute("PRAGMA journal_mode = DELETE");
  } catch (error) {
    throw new Error(
      `Could not prepare ${file} for its new name. Close other programs that have it open and start again.`,
      { cause: error },
    );
  } finally {
    client.close();
  }

  const left = findFiles(file, COMPANIONS);
  if (left.length > 0) {
    throw new Error(`Could not rename ${file}, because SQLite still uses ${left.join(", ")}.`);
  }
}
