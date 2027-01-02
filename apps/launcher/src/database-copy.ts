/**
 * The copy of the databases that an update can go back to. Only while no server runs, because these files
 * belong together.
 */
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";

/** The second has the background work, which goes on with what the first has. */
const DATABASES = ["clanki.db", "workflows.db"];
const FILES = DATABASES.flatMap((name) => [name, `${name}-wal`]);
/** SQLite makes new ones. */
const INDEXES = DATABASES.map((name) => `${name}-shm`);

const getData = (home: string) => join(home, "data");
/** Exists only while it is complete and its update has not ended. */
const getCopy = (home: string) => join(getData(home), "before-update");
const getUnfinishedCopy = (home: string) => `${getCopy(home)}.unfinished`;

function copyFiles(from: string, to: string) {
  for (const name of FILES) {
    if (existsSync(join(from, name))) {
      // At once and without taking space, on a disk that can.
      copyFileSync(join(from, name), join(to, name), constants.COPYFILE_FICLONE);
      // A power cut could otherwise leave the name without the data.
      const file = openSync(join(to, name), "r+");
      fsyncSync(file);
      closeSync(file);
    }
  }
}

export function saveDatabase(home: string): void {
  const unfinished = getUnfinishedCopy(home);
  rmSync(unfinished, { recursive: true, force: true });
  mkdirSync(unfinished, { mode: 0o700 });
  copyFiles(getData(home), unfinished);
  renameSync(unfinished, getCopy(home));
}

export function deleteCopy(home: string): void {
  const unfinished = getUnfinishedCopy(home);
  rmSync(unfinished, { recursive: true, force: true });
  if (existsSync(getCopy(home))) {
    // First, because a copy with only some of its files must never be put back.
    renameSync(getCopy(home), unfinished);
    rmSync(unfinished, { recursive: true });
  }
}

/** False when there is no copy, because then the database never changed. */
export function restoreDatabase(home: string): boolean {
  const hasCopy = existsSync(getCopy(home));
  if (hasCopy) {
    for (const name of [...FILES, ...INDEXES]) {
      rmSync(join(getData(home), name), { force: true });
    }
    copyFiles(getCopy(home), getData(home));
  }
  deleteCopy(home);
  return hasCopy;
}
