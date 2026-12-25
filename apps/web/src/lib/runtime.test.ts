import {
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

import { lockDataDirectory } from "#/db/lock.ts";

const migrations = join(import.meta.dirname, "../../drizzle");
let directory: string;
let stop: (() => Promise<void>) | undefined;

/** Starts the server's runtime as a new process would, and returns what tells the data apart. */
async function start(folder: string) {
  vi.resetModules();
  vi.stubEnv("CLANKI_HOME", join(directory, "home"));
  vi.stubEnv("DATA_DIR", join(directory, folder));
  const { startRuntime, stopRuntime } = await import("#/lib/runtime.ts");
  const { getDb } = await import("#/db/index.ts");
  stop = stopRuntime;
  await startRuntime(migrations);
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
  expect(await first.listNotes()).toEqual([{ text: "first" }]);
  expect(listDatabases().filter((name) => name.startsWith("ontology"))).toEqual([]);
  await first.addNote("second");
  await stop?.();

  const second = await start("data");
  expect(await second.listNotes()).toEqual([{ text: "first" }, { text: "second" }]);
});

it.each(["clanki.db", "clanki.db-wal"])(
  "refuses to choose between the old database and %s, and changes neither",
  async (name) => {
    writeFileSync(join(directory, "data", name), "other");
    const files = listDatabases();
    const read = () => files.map((file) => readFileSync(join(directory, "data", file)));
    const before = read();

    await expect(start("data")).rejects.toThrow("contains both ontology.db");

    expect(listDatabases()).toEqual(files);
    expect(read()).toEqual(before);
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
