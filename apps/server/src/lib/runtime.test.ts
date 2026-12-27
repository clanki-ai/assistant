import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { Database } from "@clanki/db";
import { lockDataDirectory } from "@clanki/db/lock";
import { Db } from "@clanki/db/service";
import { trustRows } from "@clanki/db/trust-rows";
import { createEntity } from "@clanki/ontology/entities";
import { createLink } from "@clanki/ontology/links";
import { createOneTimeLink, redeemLink } from "#/lib/auth/links.ts";
// `start()` loads it again for each test. Reading all of its files the first time takes seconds, and
// would count towards the time limit of the first test.
await import("#/lib/runtime.ts");

let directory: string;
let stop: (() => Promise<void>) | undefined;

async function start() {
  vi.resetModules();
  vi.stubEnv("CLANKI_HOME", directory);
  const { startRuntime, stopRuntime } = await import("#/lib/runtime.ts");
  const { getDb } = await import("@clanki/db");
  stop = stopRuntime;
  await startRuntime(() => Promise.resolve(new Response()));
  return {
    addNote: async (text: string) => {
      await getDb().run(sql`CREATE TABLE IF NOT EXISTS note (text TEXT)`);
      await getDb().run(sql`INSERT INTO note VALUES (${text})`);
    },
    listNotes: () => getDb().all(sql`SELECT text FROM note`),
  };
}

/** With the database of the runtime that runs now, whose modules are not the ones loaded here. */
const run = <A, E>(effect: Effect.Effect<A, E, Db>, db: Database) =>
  Effect.runPromise(
    Effect.provideService(effect, Db, { query: (query) => Effect.promise(async () => query(db)) }),
  );

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "clanki-runtime-"));
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(async () => {
  await stop?.();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

it("keeps the data at the next start", async () => {
  const { addNote } = await start();
  await addNote("first");
  await stop?.();

  const { listNotes } = await start();
  expect(await listNotes()).toStrictEqual([{ text: "first" }]);
});

it("creates no database while another process uses the folder", async () => {
  const release = await lockDataDirectory(join(directory, "data"));
  try {
    await expect(start()).rejects.toThrow("Another Clanki");
    expect(existsSync(join(directory, "data/clanki.db"))).toBe(false);
  } finally {
    release();
  }
});

it("does not start with settings that it cannot read", async () => {
  writeFileSync(join(directory, "settings.json"), "{");

  await expect(start()).rejects.toThrow("settings.json");
});

it("starts while `clanki link` checks whether a server is running", async () => {
  mkdirSync(join(directory, "data"));
  const check = spawn(process.execPath, [
    "--eval",
    `const { DatabaseSync } = require("node:sqlite");
    new DatabaseSync(process.argv[1]).exec("BEGIN IMMEDIATE");
    console.log("claimed");
    setTimeout(() => process.exit(), 300);`,
    join(directory, "data/server.lock"),
  ]);
  await once(check.stdout, "data");

  await expect(start()).resolves.toBeDefined();
});

it("makes links worthless that were created before it started", async () => {
  const address = "http://127.0.0.1:3000";
  await start();
  const { getDb } = await import("@clanki/db");
  const { href: link } = await run(createOneTimeLink(address), getDb());
  await stop?.();

  await start();
  const { getDb: getDbAgain } = await import("@clanki/db");
  const redeem = async (url: string) => run(redeemLink(new URL(url).hash.slice(1)), getDbAgain());
  expect(await redeem(link)).toBeNull();
  expect(await redeem((await run(createOneTimeLink(address), getDbAgain())).href)).not.toBeNull();
});

async function listIndexes() {
  const { getDb } = await import("@clanki/db");
  return trustRows<{ name: string; tbl_name: string }>(
    await getDb().all(
      sql`SELECT name, tbl_name FROM sqlite_schema WHERE type = 'index' AND tbl_name GLOB 'entity_*' ORDER BY tbl_name`,
    ),
  );
}

it("gives the tables of an older version their indexes", async () => {
  await start();
  const { getDb } = await import("@clanki/db");
  const db = getDb();
  await run(createEntity({ name: "maker", columns: [] }), db);
  await run(createEntity({ name: "film", columns: [] }), db);
  const received = { name: "received_at", type: "integer", required: true } as const;
  await run(
    createEntity({ name: "mail", columns: [received] }, { managedBy: "gmail", contractVersion: 3 }),
    db,
  );
  await run(
    createLink({ source: "film", target: "maker", linkName: "maker", required: false }),
    db,
  );
  for (const { name } of await listIndexes()) {
    await db.run(sql`DROP INDEX ${sql.identifier(name)}`);
  }
  expect(await listIndexes()).toStrictEqual([]);
  await stop?.();

  await start();
  const indexes = await listIndexes();
  expect(indexes.map((index) => index.tbl_name)).toStrictEqual(["entity_film", "entity_mail"]);
  await stop?.();

  await start();
  expect(await listIndexes()).toStrictEqual(indexes);
});

it.each([0o770, 0o702])(
  "refuses a data folder that others can change, with mode %o",
  async (mode) => {
    mkdirSync(join(directory, "data"));
    chmodSync(join(directory, "data"), mode);

    await expect(start()).rejects.toThrow(/chmod go-w.*CLANKI_HOME/);
    expect(existsSync(join(directory, "data/clanki.db"))).toBe(false);
  },
);
