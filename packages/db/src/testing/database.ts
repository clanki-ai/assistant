import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { user } from "../auth-schema.ts";
import { closeDatabase, initDatabase, type Database } from "../index.ts";
import { migrationsFolder } from "../migrations.ts";

const journalSchema = z.looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) });

/** The migrations that a version had whose last one was `lastTag`. */
export function copyMigrationsUntil(lastTag: string, directory: string): string {
  const folder = join(directory, "drizzle");
  cpSync(migrationsFolder, folder, { recursive: true });
  const file = join(folder, "meta/_journal.json");
  const journal = journalSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const end = journal.entries.findIndex(({ tag }) => tag === lastTag) + 1;
  writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }));
  return folder;
}

/**
 * Opens a migrated database in a temporary directory, the way the server does at startup. With
 * `old`, a version with fewer migrations made and filled it.
 */
export async function openTestDatabase(old?: {
  lastTag: string;
  fill: (db: Database) => Promise<void>;
}) {
  const directory = mkdtempSync(join(tmpdir(), "clanki-test-"));
  const options = { file: join(directory, "test.db"), migrationsFolder };
  if (old) {
    const folder = copyMigrationsUntil(old.lastTag, directory);
    await old.fill(await initDatabase({ ...options, migrationsFolder: folder }));
    closeDatabase();
  }
  const db = await initDatabase(options);

  return {
    db,
    directory,
    reopen: () => {
      closeDatabase();
      return initDatabase(options);
    },
    dispose: () => {
      closeDatabase();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** Gives the owner, whom the migrations create, an ID that tests can rely on. */
export async function createTestUser(db: Database): Promise<string> {
  await db.update(user).set({ id: "user-1" });
  return "user-1";
}

const LOCK_SCRIPT = `
  import { createClient } from "@libsql/client";
  import { once } from "node:events";
  const [url] = process.argv.slice(1);
  const transaction = await createClient({ url, timeout: 5_000 }).transaction("write");
  console.log("locked");
  await once(process.stdin.resume(), "end");
  await transaction.commit();
`;

/** Lets another process hold the write lock of a database until `release`. Returns once it has it. */
export async function lockDatabase(file: string) {
  const args = ["--input-type=module", "-e", LOCK_SCRIPT, `file:${file}`];
  const child = spawn(process.execPath, args, {
    cwd: import.meta.dirname,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const released = once(child, "close");
  const isLocked = await Promise.race([
    once(child.stdout, "data").then(() => true),
    released.then(() => false),
  ]);
  if (!isLocked) {
    throw new Error("The other process could not lock the database");
  }
  return {
    release: async () => {
      child.stdin.end();
      await released;
    },
  };
}
