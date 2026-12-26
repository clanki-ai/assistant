import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { migrationsFolder } from "./migrations.ts";
import { copyMigrationsUntil } from "./testing/database.ts";

import { openDatabase, type Database } from "./client.ts";

/** The last one of the version that had accounts. */
const LAST_WITH_ACCOUNTS = "0010_assistant_chats";

let directory: string;
let db: Database;

const open = (folder: string) =>
  openDatabase({ file: join(directory, "clanki.db"), migrationsFolder: folder });

/** A database as the version with accounts made it. */
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "clanki-upgrade-"));
  db = await open(copyMigrationsUntil(LAST_WITH_ACCOUNTS, directory));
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
  await db.run(sql`CREATE TABLE email (id INTEGER PRIMARY KEY, subject TEXT)`);
  await db.run(sql`INSERT INTO email VALUES (7, 'Your parcel')`);
  await db.run(sql`INSERT INTO integrations
    (id, user_id, type, display_name, status, config, credential_ref, contract_version, gmail_address, created_at)
    VALUES (3, 'u1', 'gmail', 'Gmail', 'connected', '{"maxMessages":9}', 'a2', 2, 'ada@example.com', 1)`);
  await db.run(sql`INSERT INTO integration_external_ids
    (integration_id, external_kind, external_id, entity_name, row_id)
    VALUES (3, 'message', '18f0', 'email', 7)`);
  await db.run(sql`INSERT INTO integration_sync_runs (integration_id, status, started_at, stats)
    VALUES (3, 'running', 1, '{}')`);
  for (const type of ["gmail-sync", "schedule:gmail-watch-renewal", "automation-run"]) {
    await db.run(sql`INSERT INTO jobs (id, type, payload, run_at, created_at, updated_at)
      VALUES (${type}, ${type}, '{}', 1, 1, 1)`);
  }
});
afterEach(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

async function upgrade() {
  db.$client.close();
  db = await open(migrationsFolder);
}

it("keeps the user, and what belongs to them", async () => {
  await upgrade();

  expect(await db.all(sql`SELECT id FROM user`)).toStrictEqual([{ id: "u1" }]);
  expect(await db.all(sql`SELECT user_id, name FROM automations`)).toStrictEqual([
    { user_id: "u1", name: "mine" },
  ]);
});

it("disconnects Gmail, keeps its mail, and leaves a notice for the user", async () => {
  await upgrade();

  expect(
    await db.all(sql`SELECT id, status, config, last_address FROM integrations`),
  ).toStrictEqual([
    {
      id: 3,
      status: "disconnected",
      config: '{"maxMessages":9}',
      last_address: "ada@example.com",
    },
  ]);
  expect(
    await db.all(sql`SELECT subject, external_id FROM email
      JOIN integration_external_ids ON row_id = email.id WHERE integration_id = 3`),
  ).toStrictEqual([{ subject: "Your parcel", external_id: "18f0" }]);
  expect(await db.all(sql`SELECT name FROM clanki_settings`)).toStrictEqual([
    { name: "gmail-notice" },
  ]);
  // It would keep the next sync from starting.
  expect(await db.all(sql`SELECT status FROM integration_sync_runs`)).toStrictEqual([
    { status: "failed" },
  ]);
  // Those of Gmail have nothing left that could run them.
  expect(await db.all(sql`SELECT type FROM jobs`)).toStrictEqual([{ type: "automation-run" }]);
});

it("says nothing about Gmail to who never connected it", async () => {
  await db.run(sql`DELETE FROM integrations`);
  await upgrade();
  expect(await db.all(sql`SELECT name FROM clanki_settings`)).toStrictEqual([]);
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

  expect(listReadable()).toStrictEqual([]);
});
