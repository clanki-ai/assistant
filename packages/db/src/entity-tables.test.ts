import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { openDatabase } from "./client.ts";
import { migrationsFolder } from "./migrations.ts";
import { openTestDatabase } from "./testing/database.ts";

/** Of the last version whose entities had no prefix. */
const LAST_MIGRATION = "0016_gmail_notice";

let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeEach(async () => {
  database = await openTestDatabase({
    lastTag: LAST_MIGRATION,
    fill: async (db) => {
      for (const statement of [
        sql`CREATE TABLE film (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, title TEXT)`,
        // The name that the table of `film` gets.
        sql`CREATE TABLE entity_film (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, note TEXT)`,
        sql`CREATE TABLE watched (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, film_id INTEGER REFERENCES film(id))`,
        sql`INSERT INTO ontology_entities (name, created_at) VALUES ('film', 1), ('entity_film', 1), ('watched', 1)`,
        sql`INSERT INTO film (id, title) VALUES (4, 'Alien'), (9, 'Heat')`,
        sql`DELETE FROM film WHERE id = 9`,
        sql`INSERT INTO entity_film (note) VALUES ('long')`,
        sql`INSERT INTO watched (film_id) VALUES (4)`,
        sql`CREATE INDEX film_title ON film (title)`,
        sql`CREATE TRIGGER film_watched AFTER INSERT ON watched BEGIN UPDATE film SET title = 'seen' WHERE id = new.film_id; END`,
      ]) {
        await db.run(statement);
      }
    },
  });
});
afterEach(() => database.dispose());

const read = async (db = database.db) => ({
  film: await db.all(sql`SELECT * FROM entity_film`),
  entityFilm: await db.all(sql`SELECT * FROM entity_entity_film`),
  watched: await db.all(sql`SELECT * FROM entity_watched`),
  lastFilm: await db.all(sql`SELECT seq FROM sqlite_sequence WHERE name = 'entity_film'`),
  index: await db.all(sql`SELECT tbl_name FROM sqlite_schema WHERE name = 'film_title'`),
});
const expected = {
  film: [{ id: 4, title: "Alien" }],
  entityFilm: [{ id: 1, note: "long" }],
  watched: [{ id: 1, film_id: 4 }],
  lastFilm: [{ seq: 9 }],
  index: [{ tbl_name: "entity_film" }],
};

it("renames the tables of entities with everything in them, once", async () => {
  expect(await read()).toStrictEqual(expected);
  expect(await read(await database.reopen())).toStrictEqual(expected);
});

it("keeps links and triggers working", async () => {
  await expect(
    database.db.run(sql`INSERT INTO entity_watched (film_id) VALUES (99)`),
  ).rejects.toHaveProperty("cause.message", expect.stringContaining("FOREIGN KEY"));

  await database.db.run(sql`INSERT INTO entity_watched (film_id) VALUES (4)`);
  expect((await read()).film).toStrictEqual([{ id: 4, title: "seen" }]);
});

it("does not open, and renames nothing, when one table cannot be renamed", async () => {
  for (const statement of [
    sql`ALTER TABLE entity_film RENAME TO film`,
    sql`ALTER TABLE entity_entity_film RENAME TO entity_film`,
    sql`ALTER TABLE entity_watched RENAME TO watched`,
    // In the way of the second one, because SQLite ignores case.
    sql`CREATE TABLE ENTITY_WATCHED (id INTEGER)`,
  ]) {
    await database.db.run(statement);
  }

  await expect(database.reopen()).rejects.toHaveProperty(
    "message",
    expect.stringContaining("entity_watched"),
  );

  const db = await openDatabase({ file: join(database.directory, "test.db"), migrationsFolder });
  const tables = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_schema WHERE name IN ('film', 'entity_film', 'watched', 'entity_entity_film')`,
  );
  db.$client.close();
  expect(tables.map(({ name }) => name).toSorted()).toStrictEqual([
    "entity_film",
    "film",
    "watched",
  ]);
});

it("leaves a table of Clanki alone when an entity has the same name", async () => {
  await database.db.run(
    sql`INSERT INTO ontology_entities (name, created_at) VALUES ('sessions', 1)`,
  );
  await database.db.run(sql`CREATE TABLE entity_sessions (id INTEGER PRIMARY KEY)`);

  const db = await database.reopen();

  const columns = await db.all<{ name: string }>(sql`PRAGMA table_info(sessions)`);
  expect(columns.map(({ name }) => name)).toContain("secret_hash");
});

it("gives nothing of Clanki itself a name with the prefix", async () => {
  const names = await database.db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_schema WHERE name GLOB 'entity_*'`,
  );
  expect(names.map(({ name }) => name).toSorted()).toStrictEqual([
    "entity_entity_film",
    "entity_film",
    "entity_watched",
  ]);
});
