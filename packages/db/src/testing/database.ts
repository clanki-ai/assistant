import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { afterAll, afterEach, beforeEach } from "vite-plus/test";

import { EntityQueries } from "../entity-queries.ts";
import { user } from "../schema.ts";
import { Db, type Database } from "../service.ts";
import { closeDatabase, initDatabase, migrationsFolder } from "../startup.ts";

export const testServices = Layer.merge(Db.layer, EntityQueries.layer);

/** One for a whole file, because each start of the process that reads takes long. */
const runtime = ManagedRuntime.make(testServices);

export const runWithDb = <A, E>(effect: Effect.Effect<A, E, Db | EntityQueries>) =>
  runtime.runPromise(effect);

/** The file of an empty database. All migrations take longer than most tests, so they run once. */
let migrated: Buffer | undefined;

export async function openTestDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "clanki-test-"));
  const file = join(directory, "test.db");
  const open = async () => {
    const db = await initDatabase({ file, migrationsFolder });
    // Each write would wait for the disk, and with it the whole process. In CI that can take seconds.
    await db.run(sql`PRAGMA synchronous = OFF`);
    return db;
  };
  if (migrated) {
    writeFileSync(file, migrated);
  }
  const db = await open();
  // Complete, because opening a database ends with emptying its write-ahead log.
  migrated ??= readFileSync(file);

  return {
    db,
    directory,
    reopen: () => {
      closeDatabase();
      return open();
    },
    dispose: () => {
      closeDatabase();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** Removes the database only after the other hooks of the file. */
export function setUpTestDatabase() {
  let database: Awaited<ReturnType<typeof openTestDatabase>>;
  beforeEach(async () => {
    database = await openTestDatabase();
  });
  afterEach(() => database.dispose());
  afterAll(() => runtime.dispose());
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
