import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";

const OWNER_ONLY = 0o600;

/**
 * Makes sure a SQLite file exists and only its owner can read it, whatever the
 * permissions of its directory. SQLite gives the files it adds the same mode.
 */
export function ensurePrivateDatabaseFile(file: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  closeSync(openSync(file, "a", OWNER_ONLY));

  for (const path of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) {
    if (existsSync(path)) {
      chmodSync(path, OWNER_ONLY);
    }
  }
}
