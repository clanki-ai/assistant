import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { z } from "zod";

import { openDatabase, type Database } from "./client.ts";

const migrations = join(import.meta.dirname, "../../drizzle");
/** The last one of the version that had accounts. */
const LAST_WITH_ACCOUNTS = "0010_assistant_chats";
const journalSchema = z.looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) });

let directory: string;
let db: Database;

const open = (migrationsFolder: string) =>
  openDatabase({ file: join(directory, "clanki.db"), migrationsFolder });

/** A database as the version with accounts made it. */
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "clanki-upgrade-"));
  const old = join(directory, "drizzle");
  cpSync(migrations, old, { recursive: true });
  const file = join(old, "meta/_journal.json");
  const journal = journalSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const end = journal.entries.findIndex(({ tag }) => tag === LAST_WITH_ACCOUNTS) + 1;
  writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }));

  db = await open(old);
  // That version did not have it.
  await db.run(sql`PRAGMA user_version = 0`);
  await db.run(
    sql`INSERT INTO user (id, name, email) VALUES ('u1', 'Sam', 'sam-email@example.test')`,
  );
  await db.run(sql`INSERT INTO session (id, expires_at, token, updated_at, user_id)
    VALUES ('s1', 1, 'old-session-token', 1, 'u1')`);
  await db.run(sql`INSERT INTO account
    (id, account_id, provider_id, user_id, password, access_token, refresh_token, scope, updated_at)
    VALUES
    ('a1', 'u1', 'credential', 'u1', 'old-password-hash', NULL, NULL, NULL, 1),
    ('a2', '9', 'google', 'u1', NULL, 'old-google-access', 'old-google-refresh', 'openid https://www.googleapis.com/auth/gmail.readonly', 1)`);
  await db.run(sql`INSERT INTO automations (user_id, name, definition, created_at, updated_at)
    VALUES ('u1', 'mine', '{}', 1, 1)`);
});
afterEach(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

async function upgrade() {
  db.$client.close();
  db = await open(migrations);
}

it("keeps the user, and what belongs to them", async () => {
  await upgrade();

  expect(await db.all(sql`SELECT id FROM user`)).toEqual([{ id: "u1" }]);
  expect(await db.all(sql`SELECT user_id, name FROM automations`)).toEqual([
    { user_id: "u1", name: "mine" },
  ]);
});

it("names the table when an entity already has the name of a new one", async () => {
  await db.run(sql`CREATE TABLE sessions (title TEXT)`);

  await expect(upgrade()).rejects.toThrow("sessions");
});

const listReadable = () => {
  const files = readdirSync(directory).filter((name) => name.startsWith("clanki.db"));
  const text = files.map((name) => readFileSync(join(directory, name), "latin1")).join("");
  return [
    "old-password-hash",
    "old-session-token",
    "old-google-access",
    "old-google-refresh",
    "sam-email",
  ].filter((secret) => text.includes(secret));
};

it("leaves nothing of the accounts readable in the files", async () => {
  expect(listReadable()).toHaveLength(5);

  await upgrade();

  expect(listReadable()).toEqual([]);
});
