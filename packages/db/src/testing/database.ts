import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import { afterEach, beforeEach } from "vite-plus/test";

import { user } from "../auth-schema.ts";
import { closeDatabase, initDatabase, type Database } from "../index.ts";
import { migrationsFolder } from "../migrations.ts";
import { Db } from "../service.ts";

/** For tests of code that uses promises. Test an effect with `it.effect`. */
export const runWithDb = <A, E>(effect: Effect.Effect<A, E, Db>) =>
  Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));

/** Opens a migrated database in a temporary directory, the way the server does at startup. */
export async function openTestDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "clanki-test-"));
  const options = { file: join(directory, "test.db"), migrationsFolder };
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

/** Opens a new database for each test, and removes it after the other hooks of the file. */
export function setUpTestDatabase() {
  let database: Awaited<ReturnType<typeof openTestDatabase>>;
  beforeEach(async () => {
    database = await openTestDatabase();
  });
  afterEach(() => database.dispose());
  return {
    get db() {
      return database.db;
    },
    get directory() {
      return database.directory;
    },
    reopen: () => database.reopen(),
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
