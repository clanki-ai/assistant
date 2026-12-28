import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { closeDatabase, initDatabase } from "./index.ts";
import { migrationsFolder } from "./migrations.ts";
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
