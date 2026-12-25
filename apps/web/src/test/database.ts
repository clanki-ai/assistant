import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { user } from "#/db/auth-schema.ts";
import { closeDatabase, initDatabase, type Database } from "#/db/index.ts";

/** Opens a migrated database in a temporary directory, the way the server does at startup. */
export async function openTestDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "clanki-test-"));
  const options = {
    file: join(directory, "test.db"),
    migrationsFolder: join(import.meta.dirname, "../../drizzle"),
  };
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

/** Gives the owner, whom the migrations create, an ID that tests can rely on. */
export async function createTestUser(db: Database): Promise<string> {
  await db.update(user).set({ id: "user-1" });
  return "user-1";
}
