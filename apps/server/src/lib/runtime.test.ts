import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { trustRows } from "@clanki/db/raw-sql";
import { query } from "@clanki/db/service";
import { lockDataDirectory } from "@clanki/db/startup";
import { createEntity } from "@clanki/ontology/entities";
import { createLink } from "@clanki/ontology/links";
import { createOneTimeLink, redeemCredential } from "#/lib/auth/index.ts";
// `start()` loads it again for each test. Reading all of its files the first time takes seconds, and
// would count towards the time limit of the first test.
await import("#/lib/runtime.ts");

let directory: string;
let stop: (() => Promise<void>) | undefined;

async function start() {
  vi.resetModules();
  vi.stubEnv("CLANKI_HOME", directory);
  const { startRuntime, stopRuntime } = await import("#/lib/runtime.ts");
  const { runEffect } = await import("#/lib/services.ts");
  stop = stopRuntime;
  await startRuntime(() => Promise.resolve(new Response()));
  return runEffect;
}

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
  const run = await start();
  await run(query((db) => db.run(sql`CREATE TABLE note (text TEXT)`)));
  await run(query((db) => db.run(sql`INSERT INTO note VALUES ('first')`)));
  await stop?.();

  const runAgain = await start();
  expect(await runAgain(query((db) => db.all(sql`SELECT text FROM note`)))).toStrictEqual([
    { text: "first" },
  ]);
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
  const run = await start();
  const { href: link } = await run(createOneTimeLink(address));
  await stop?.();

  const runAgain = await start();
  const redeem = (url: string) =>
    runAgain(
      redeemCredential(
        { link: new URL(url).hash.slice(1) },
        { address: "192.0.2.1", getLocalSecret: () => "the-local-secret" },
      ),
    );
  await expect(redeem(link)).rejects.toMatchObject({ status: 401 });
  const { href: newLink } = await runAgain(createOneTimeLink(address));
  await expect(redeem(newLink)).resolves.toBeDefined();
});

const listIndexes = query(async (db) =>
  trustRows<{ name: string; tbl_name: string }>(
    await db.all(
      sql`SELECT name, tbl_name FROM sqlite_schema WHERE type = 'index' AND tbl_name GLOB 'entity_*' ORDER BY tbl_name`,
    ),
  ),
);

it("gives the tables of an older version their indexes", async () => {
  let run = await start();
  await run(createEntity({ name: "maker", columns: [] }));
  await run(createEntity({ name: "film", columns: [] }));
  const received = { name: "received_at", type: "integer", required: true } as const;
  await run(
    createEntity({ name: "mail", columns: [received] }, { managedBy: "gmail", contractVersion: 3 }),
  );
  await run(createLink({ source: "film", target: "maker", linkName: "maker", required: false }));
  for (const { name } of await run(listIndexes)) {
    await run(query((db) => db.run(sql`DROP INDEX ${sql.identifier(name)}`)));
  }
  expect(await run(listIndexes)).toStrictEqual([]);
  await stop?.();

  run = await start();
  const indexes = await run(listIndexes);
  expect(indexes.map((index) => index.tbl_name)).toStrictEqual(["entity_film", "entity_mail"]);
  await stop?.();

  run = await start();
  expect(await run(listIndexes)).toStrictEqual(indexes);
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
