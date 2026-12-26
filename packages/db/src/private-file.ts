import { chmodSync, closeSync, existsSync, mkdirSync, openSync, statSync } from "node:fs";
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

/**
 * Creates the data folder, or refuses one that other users can change. They could put another
 * database or secret in it, whatever the permissions of the files.
 */
export function ensurePrivateDirectory(directory: string): void {
  mkdirSync(directory, { recursive: true, mode: OWNER_ONLY | 0o100 });
  const { mode, uid } = statSync(directory);
  if (process.platform === "win32") {
    return;
  }
  if (uid !== process.getuid?.() && uid !== 0) {
    throw new Error(
      `The data folder ${directory} belongs to another user of this computer. Run Clanki as that user, or use another folder.`,
    );
  }
  if ((mode & 0o022) !== 0) {
    throw new Error(
      `Other users of this computer can change the data folder ${directory}. Run \`chmod go-w "${directory}"\`, or set DATA_DIR to another folder if that does not help, and start again.`,
    );
  }
}
