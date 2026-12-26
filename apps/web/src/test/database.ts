import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { user } from "#/db/auth-schema.ts";
import { closeDatabase, initDatabase, type Database } from "#/db/index.ts";

/** Opens a migrated database in a temporary directory, the way the server does at startup. */
export async function openTestDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "clanki-test-"));
  const options = {
    file: join(directory, "test.db"),
    migrationsFolder: join(import.meta.dirname, "../../drizzle"),
  };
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
  import { setTimeout as sleep } from "node:timers/promises";
  const [url, ms] = process.argv.slice(1);
  const transaction = await createClient({ url }).transaction("write");
  console.log("locked");
  await sleep(Number(ms));
  await transaction.commit();
`;

/** Lets another process hold the write lock of a database. Returns once it has it. */
export async function lockDatabase(file: string, ms: number) {
  const args = ["--input-type=module", "-e", LOCK_SCRIPT, `file:${file}`, String(ms)];
  const child = spawn(process.execPath, args, {
    cwd: import.meta.dirname,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const released = once(child, "close");
  const isLocked = await Promise.race([
    once(child.stdout, "data").then(() => true),
    released.then(() => false),
  ]);
  if (!isLocked) {
    throw new Error("The other process could not lock the database");
  }
  return { released };
}
