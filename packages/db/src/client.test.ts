import { chmodSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { openLibraryDatabase } from "./client.ts";
import { lockDatabase, setUpTestDatabase } from "./testing/database.ts";

const database = setUpTestDatabase();

describe("local database", () => {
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
  it("saves what is written after the database was busy", async () => {
    const file = join(database.directory, "test.db");
    await database.db.run(sql`CREATE TABLE film (title TEXT)`);
    // In place of 5 seconds, until the busy error replaces the connection.
    await database.db.run(sql`PRAGMA busy_timeout = 50`);
    const { release } = await lockDatabase(file);
    const add = (title: string) => database.db.run(sql`INSERT INTO film VALUES (${title})`);
    await expect(add("during")).rejects.toThrow("Failed query");
    await release();

    await add("after");
    await database.db.batch([add("in a batch")]);

    const other = createClient({ url: `file:${file}` });
    const { rows } = await other.execute("SELECT title FROM film");
    other.close();
    expect(rows.map(({ title }) => title)).toStrictEqual(["after", "in a batch"]);
    expect(await database.db.get(sql`PRAGMA secure_delete`)).toStrictEqual({ secure_delete: 1 });
  });

  it("lets a library use transactions, also after its database was busy", async () => {
    const file = join(database.directory, "library.db");
    const client = await openLibraryDatabase(file);
    onTestFinished(() => client.close());
    await client.execute("CREATE TABLE film (title TEXT)");
    await client.execute("PRAGMA busy_timeout = 50");
    const { release } = await lockDatabase(file);
    await expect(client.transaction("write")).rejects.toThrow("SQLITE_BUSY");
    await release();

    const transaction = await client.transaction("write");
    await transaction.execute("INSERT INTO film VALUES ('after')");
    await transaction.commit();

    const other = createClient({ url: `file:${file}` });
    const { rows } = await other.execute("SELECT title FROM film");
    other.close();
    expect(rows.map(({ title }) => title)).toStrictEqual(["after"]);
    expect((await client.execute("PRAGMA secure_delete")).rows).toMatchObject([
      { secure_delete: 1 },
    ]);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("refuses transactions, which could lose a write after the database was busy", async () => {
    await expect(database.db.transaction(() => Promise.resolve())).rejects.toThrow("db.batch()");
  });
});
