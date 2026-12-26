import { chmodSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { user } from "./auth-schema.ts";
import { getDb } from "./index.ts";
import { automations } from "./schema.ts";
import { createTestUser, lockDatabase, openTestDatabase } from "./testing/database.ts";

let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeEach(async () => {
  database = await openTestDatabase();
});
afterEach(() => database.dispose());

describe("local database", () => {
  it("keeps data when the server starts again", async () => {
    const userId = await createTestUser(database.db);

    await database.reopen();

    expect(await getDb().select().from(user)).toMatchObject([{ id: userId }]);
  });

  it("returns values of a column named length", async () => {
    await database.db.run(sql`CREATE TABLE film (title TEXT, length INTEGER)`);
    const film = { title: "Alien", length: 117 };

    expect(
      await database.db.all(sql`INSERT INTO film VALUES (${film.title}, 117) RETURNING *`),
    ).toStrictEqual([film]);
    const [, rows] = await database.db.batch([
      database.db.run(sql`DELETE FROM film WHERE length = 1`),
      database.db.all(sql`SELECT * FROM film`),
    ]);
    expect(rows).toStrictEqual([film]);
  });

  it("keeps its files private, also when they were created readable", async () => {
    const modes = () =>
      readdirSync(database.directory).map(
        (name) => [name, statSync(join(database.directory, name)).mode & 0o777] as const,
      );
    chmodSync(join(database.directory, "test.db"), 0o644);

    await database.reopen();

    expect(modes().map(([name]) => name)).toContain("test.db-wal");
    expect(modes().filter(([, mode]) => mode !== 0o600)).toStrictEqual([]);
  });

  // libSQL reports such writes as done, but does not save them.
  // oxlint-disable-next-line clanki/no-test-timeout-or-unreasoned-skip -- the lock has to outlast the 5 s busy timeout
  it("saves what is written after the database was busy", { timeout: 20_000 }, async () => {
    const file = join(database.directory, "test.db");
    await database.db.run(sql`CREATE TABLE film (title TEXT)`);
    const { released } = await lockDatabase(file, 5_500);
    const add = (title: string) => database.db.run(sql`INSERT INTO film VALUES (${title})`);
    await expect(add("during")).rejects.toThrow("Failed query");
    await released;

    await add("after");
    await database.db.batch([add("in a batch")]);

    const other = createClient({ url: `file:${file}` });
    const { rows } = await other.execute("SELECT title FROM film");
    other.close();
    expect(rows.map(({ title }) => title)).toStrictEqual(["after", "in a batch"]);
    expect(await database.db.get(sql`PRAGMA secure_delete`)).toStrictEqual({ secure_delete: 1 });
  });

  it("refuses transactions, which could lose a write after the database was busy", async () => {
    // oxlint-disable-next-line clanki/no-db-transaction -- checks that it throws
    await expect(database.db.transaction(() => Promise.resolve())).rejects.toThrow("db.batch()");
  });

  it("deletes a user's automations with the user", async () => {
    const userId = await createTestUser(database.db);
    await database.db.insert(automations).values({ userId, name: "a", definition: "{}" });

    await database.db.delete(user).where(eq(user.id, userId));

    expect(await database.db.select().from(automations)).toStrictEqual([]);
  });
});
