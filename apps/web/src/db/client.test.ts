import { chmodSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { user } from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";
import { automations } from "#/db/schema.ts";
import { createTestUser, openTestDatabase } from "#/test/database.ts";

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
    ).toEqual([film]);
    const [, rows] = await database.db.batch([
      database.db.run(sql`DELETE FROM film WHERE length = 1`),
      database.db.all(sql`SELECT * FROM film`),
    ]);
    expect(rows).toEqual([film]);
  });

  it("keeps its files private, also when they were created readable", async () => {
    const modes = () =>
      readdirSync(database.directory).map(
        (name) => [name, statSync(join(database.directory, name)).mode & 0o777] as const,
      );
    chmodSync(join(database.directory, "test.db"), 0o644);

    await database.reopen();

    expect(modes().map(([name]) => name)).toContain("test.db-wal");
    expect(modes().filter(([, mode]) => mode !== 0o600)).toEqual([]);
  });

  it("deletes a user's automations with the user", async () => {
    const userId = await createTestUser(database.db);
    await database.db.insert(automations).values({ userId, name: "a", definition: "{}" });

    await database.db.delete(user).where(eq(user.id, userId));

    expect(await database.db.select().from(automations)).toEqual([]);
  });
});
