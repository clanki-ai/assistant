import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { lockDataDirectory } from "@clanki/db/lock";
import { migrationsFolder } from "@clanki/db/migrations";
import { createOneTimeLink, redeemLink } from "#/lib/auth/links.ts";

let directory: string;
let stop: (() => Promise<void>) | undefined;

/** Starts the server's runtime as a new process would, and returns what tells the data apart. */
async function start(folder: string) {
  vi.resetModules();
  vi.stubEnv("CLANKI_HOME", join(directory, "home"));
  vi.stubEnv("DATA_DIR", join(directory, folder));
  const { startRuntime, stopRuntime } = await import("#/lib/runtime.ts");
  const { getDb } = await import("@clanki/db");
  stop = stopRuntime;
  await startRuntime(migrationsFolder);
  return {
    addNote: async (text: string) => {
      await getDb().run(sql`CREATE TABLE IF NOT EXISTS note (text TEXT)`);
      await getDb().run(sql`INSERT INTO note VALUES (${text})`);
    },
    listNotes: () => getDb().all(sql`SELECT text FROM note`),
  };
}

/** A data folder as the previous version leaves it after a crash: the newest data is in the log. */
async function createOldFolder() {
  const { addNote } = await start("source");
  await addNote("first");
  await lockDataDirectory(join(directory, "data")).then((release) => release());
  for (const suffix of ["", "-wal", "-shm"]) {
    copyFileSync(
      join(directory, `source/clanki.db${suffix}`),
      join(directory, `data/ontology.db${suffix}`),
    );
  }
  await stop?.();
}

const listDatabases = () =>
  readdirSync(join(directory, "data")).filter((name) => /^(clanki|ontology)\./.test(name));

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "clanki-runtime-"));
  vi.spyOn(console, "info").mockImplementation(() => {});
  await createOldFolder();
});
afterEach(async () => {
  await stop?.();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

it("carries over a database with the old name, and keeps it at the next start", async () => {
  const first = await start("data");
  expect(await first.listNotes()).toStrictEqual([{ text: "first" }]);
  expect(listDatabases().filter((name) => name.startsWith("ontology"))).toStrictEqual([]);
  await first.addNote("second");
  await stop?.();

  const second = await start("data");
  expect(await second.listNotes()).toStrictEqual([{ text: "first" }, { text: "second" }]);
});

it.each(["clanki.db", "clanki.db-wal"])(
  "refuses to choose between the old database and %s, and changes neither",
  async (name) => {
    writeFileSync(join(directory, "data", name), "other");
    const files = listDatabases();
    const read = () => files.map((file) => readFileSync(join(directory, "data", file)));
    const before = read();

    await expect(start("data")).rejects.toThrow("contains both ontology.db");

    expect(listDatabases()).toStrictEqual(files);
    expect(read()).toStrictEqual(before);
  },
);

it("leaves the old database alone while another process uses the folder", async () => {
  const release = await lockDataDirectory(join(directory, "data"));
  try {
    await expect(start("data")).rejects.toThrow("Another Clanki");
    expect(existsSync(join(directory, "data/ontology.db-wal"))).toBe(true);
    expect(existsSync(join(directory, "data/clanki.db"))).toBe(false);
  } finally {
    release();
  }
});

it("starts while `clanki link` checks whether a server is running", async () => {
  const check = spawn(process.execPath, [
    "--eval",
    `const { DatabaseSync } = require("node:sqlite");
    new DatabaseSync(process.argv[1]).exec("BEGIN IMMEDIATE");
    console.log("claimed");
    setTimeout(() => process.exit(), 300);`,
    join(directory, "data/server.lock"),
  ]);
  await once(check.stdout, "data");

  const { listNotes } = await start("data");
  expect(await listNotes()).toStrictEqual([{ text: "first" }]);
});

it("makes links worthless that were created before it started", async () => {
  const address = "http://127.0.0.1:3000";
  await start("data");
  const { getDb } = await import("@clanki/db");
  const { href: link } = await createOneTimeLink(getDb(), address);
  await stop?.();

  await start("data");
  const { getDb: getDbAgain } = await import("@clanki/db");
  const redeem = async (url: string) => redeemLink(getDbAgain(), new URL(url).hash.slice(1));
  expect(await redeem(link)).toBe(false);
  expect(await redeem((await createOneTimeLink(getDbAgain(), address)).href)).toBe(true);
});

it.each([0o770, 0o702])(
  "refuses a data folder that others can change, with mode %o",
  async (mode) => {
    chmodSync(join(directory, "data"), mode);

    await expect(start("data")).rejects.toThrow(/chmod go-w.*DATA_DIR/);
    expect(listDatabases()).toContain("ontology.db");
  },
);

it("removes the secret of the accounts that no longer exist", async () => {
  writeFileSync(join(directory, "data/auth-secret"), "old");
  await start("data");
  expect(existsSync(join(directory, "data/auth-secret"))).toBe(false);
});
