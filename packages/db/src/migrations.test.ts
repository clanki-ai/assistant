import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";

import { closeDatabase, initDatabase, migrationsFolder } from "./startup.ts";
import { setUpTestDatabase } from "./testing/database.ts";

const database = setUpTestDatabase();

const readJournal = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      version: Schema.String,
      dialect: Schema.String,
      entries: Schema.Array(
        Schema.Struct({
          idx: Schema.Int,
          version: Schema.String,
          when: Schema.Int,
          tag: Schema.String,
          breakpoints: Schema.Boolean,
        }),
      ),
    }),
  ),
);

/** Opens a database of its own as it was after the migration with this tag. */
function openAt(tag: string) {
  const folder = join(database.directory, tag);
  cpSync(migrationsFolder, folder, { recursive: true });
  const file = join(folder, "meta/_journal.json");
  const journal = readJournal(readFileSync(file, "utf8"));
  const count = journal.entries.findIndex((entry) => entry.tag === tag) + 1;
  writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }));
  closeDatabase();
  return initDatabase({ file: join(database.directory, "old.db"), migrationsFolder: folder });
}

it("keeps the state of every mail message, and refuses one without a meaning after that", async () => {
  const old = await openAt("0039_spaces");
  await old.run(sql`UPDATE user SET id = 'user-1'`);
  await old.run(
    sql`INSERT INTO integrations (id, user_id, type, status, created_at) VALUES (1, 'user-1', 'gmail', 'connected', 1)`,
  );
  await old.run(
    sql`INSERT INTO stored_credentials (id, kind, sealed, created_at) VALUES ('key', 'mail', 'x', 1)`,
  );
  await old.run(
    sql`INSERT INTO imap_mailboxes (integration_id, address, credential_id) VALUES (1, 'ada@gmail.com', 'key')`,
  );
  await old.run(sql`INSERT INTO imap_messages VALUES
    (1, 'imported', 1, NULL, NULL),
    (1, 'imported in the bin', NULL, NULL, NULL),
    (1, 'failed', 2, 5000, NULL),
    (1, 'failed in the bin', NULL, 6000, NULL),
    (1, 'last try', 3, 0, NULL),
    (1, 'refused', 4, 7000, 1)`);

  const db = await openAt("0040_mail_message_states");
  const rows = await db.all(
    sql`SELECT external_id, uid, state, failed_at, refused_by FROM imap_messages ORDER BY rowid`,
  );
  expect(rows).toStrictEqual([
    { external_id: "imported", uid: 1, state: "imported", failed_at: null, refused_by: null },
    {
      external_id: "imported in the bin",
      uid: null,
      state: "imported",
      failed_at: null,
      refused_by: null,
    },
    { external_id: "failed", uid: 2, state: "failed", failed_at: 5000, refused_by: null },
    {
      external_id: "failed in the bin",
      uid: null,
      state: "failed",
      failed_at: 6000,
      refused_by: null,
    },
    { external_id: "last try", uid: 3, state: "lastTry", failed_at: null, refused_by: null },
    { external_id: "refused", uid: 4, state: "refused", failed_at: 7000, refused_by: 1 },
  ]);
  await expect(
    db.run(sql`UPDATE imap_messages SET refused_by = 1 WHERE state = 'failed'`),
  ).rejects.toThrow("Failed query");
});

it("turns off automations with tools in an AI step, and leaves the others alone", async () => {
  const old = await openAt("0040_mail_message_states");
  await old.run(sql`UPDATE user SET id = 'user-1'`);
  const trigger = { type: "schedule", cron: "0 8 * * *", timeZone: "UTC" };
  const save = { key: "save", type: "insert_row", entity: "parcel", values: { isNew: true } };
  const ask = { key: "ask", type: "run_agent", prompt: "Look it up", context: [] };
  const outputSchema = { shop: { type: "string" } };
  const define = (...steps: unknown[]) => JSON.stringify({ version: 1, trigger, steps });
  const withTools = define({ ...ask, tools: ["search"] }, save);
  const withBoth = define({ ...ask, tools: ["search"], outputSchema }, save);
  const withoutTools = define({ ...ask, outputSchema }, save);
  await old.run(sql`INSERT INTO automations
    (id, user_id, name, enabled, definition, provider, next_run_at, created_at, updated_at) VALUES
    (1, 'user-1', 'a', true, ${withTools}, 'claude', 5000, 1, 1),
    (2, 'user-1', 'b', true, ${withBoth}, 'claude', 5000, 1, 1),
    (3, 'user-1', 'c', true, ${withoutTools}, 'claude', 5000, 1, 1)`);
  await old.run(sql`INSERT INTO automation_runs
    (automation_id, event_id, status, definition_snapshot, trigger_snapshot) VALUES
    (1, 'event', 'failed', ${withTools}, '{}')`);

  const db = await openAt("0041_agent_step_tools");
  const cleaned = define({ ...ask, outputSchema: {} }, save);
  expect(
    await db.all(sql`SELECT enabled, next_run_at, definition FROM automations ORDER BY id`),
  ).toStrictEqual([
    { enabled: 0, next_run_at: null, definition: cleaned },
    { enabled: 0, next_run_at: null, definition: withoutTools },
    { enabled: 1, next_run_at: 5000, definition: withoutTools },
  ]);
  expect(await db.all(sql`SELECT definition_snapshot FROM automation_runs`)).toStrictEqual([
    { definition_snapshot: cleaned },
  ]);
});

it("moves GitHub to the address that can write, and keeps its access and approvals", async () => {
  const old = await openAt("0041_agent_step_tools");
  await old.run(sql`UPDATE user SET id = 'user-1'`);
  await old.run(
    sql`INSERT INTO stored_credentials (id, kind, sealed, created_at) VALUES ('key', 'mcp', 'x', 1)`,
  );
  await old.run(sql`INSERT INTO mcp_servers
    (id, user_id, url, name, catalog_id, status, credential_id, created_at) VALUES
    ('github', 'user-1', 'https://api.githubcopilot.com/mcp/readonly', 'GitHub', 'github', 'connected', 'key', 1),
    ('notes', 'user-1', 'https://notes.example/mcp/readonly', 'Notes', NULL, 'connected', NULL, 2)`);
  await old.run(sql`INSERT INTO mcp_tools (server_id, name, input_schema, approval) VALUES
    ('github', 'issue_read', '{}', 'allow')`);

  const db = await openAt("0042_github_write_address");
  const github = mcpCatalog.find(({ id }) => id === "github");
  expect(
    await db.all(sql`SELECT url, status, credential_id FROM mcp_servers ORDER BY created_at`),
  ).toStrictEqual([
    { url: github?.url, status: "connected", credential_id: "key" },
    { url: "https://notes.example/mcp/readonly", status: "connected", credential_id: null },
  ]);
  expect(await db.all(sql`SELECT name, approval FROM mcp_tools`)).toStrictEqual([
    { name: "issue_read", approval: "allow" },
  ]);
});
