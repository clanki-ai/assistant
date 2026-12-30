import { once } from "node:events";
import { setImmediate as nextTurn } from "node:timers/promises";

import { expect, layer } from "@effect/vitest";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Pool from "effect/Pool";
import * as TestClock from "effect/testing/TestClock";
import { beforeEach } from "vite-plus/test";

import { EntityQueries, entityQueriesLayer } from "@clanki/db/entity-queries";
import { spaces, spaceTables } from "@clanki/db/schema";
import { dbLayer, query as queryDatabase } from "@clanki/db/service";
import { runWithDb, setUpTestDatabase } from "@clanki/db/testing";

import { createEntity } from "./entities.ts";
import { runEntityQuery } from "./entity-query.ts";
import { createLink } from "./links.ts";
import { insertRows, listRows } from "./rows.ts";

const database = setUpTestDatabase();

beforeEach(async () => {
  await runWithDb(
    Effect.gen(function* () {
      const column = { type: "text", required: false } as const;
      yield* createEntity({ name: "maker", columns: [{ ...column, name: "name" }] });
      yield* createEntity({ name: "film", columns: [{ ...column, name: "released" }] });
      yield* createLink({ source: "film", target: "maker", linkName: "maker", required: false });
    }),
  );
  await database.db.batch([
    database.db.run(sql`INSERT INTO entity_maker (name) VALUES ('Ada'), ('Bo')`),
    database.db.run(
      sql`INSERT INTO entity_film (released, maker_id) VALUES ('1999-01-02', 1), ('2004-05-06', 1), ('2010-07-08', 2)`,
    ),
  ]);
});

const run = (query: string, ...params: Array<string | number | boolean>) =>
  runEntityQuery({ sql: query, params }, "everything");

const NOT_AN_ENTITY = "It may read only the tables of entities";
const ONLY_READS = "The query may only read rows";

const refused: Array<[what: string, query: string, message: string]> = [
  ["another table", "SELECT * FROM sessions", NOT_AN_ENTITY],
  ["how many rows another table has", "SELECT count(*) FROM main.SESSIONS", NOT_AN_ENTITY],
  ["it in a subquery", "SELECT (SELECT id FROM sessions) FROM entity_film", NOT_AN_ENTITY],
  [
    "it under the name of an entity",
    "WITH entity_film AS (SELECT id FROM sessions) SELECT * FROM entity_film",
    NOT_AN_ENTITY,
  ],
  [
    "it in a join that names its column with USING",
    "WITH guess(kind) AS (VALUES ('app')) SELECT guess.kind FROM guess JOIN sessions USING (kind)",
    NOT_AN_ENTITY,
  ],
  [
    "it in a join that names no column",
    "WITH guess(kind) AS (VALUES ('app')) SELECT guess.kind FROM guess NATURAL LEFT JOIN sessions",
    NOT_AN_ENTITY,
  ],
  [
    "a pragma in such a join",
    "WITH guess(name) AS (VALUES ('sessions')) SELECT guess.name FROM guess JOIN pragma_table_list USING (name)",
    NOT_AN_ENTITY,
  ],
  ["the schema", "SELECT count(*) FROM sqlite_master", NOT_AN_ENTITY],
  ["a pragma as a table", "SELECT count(*) FROM pragma_table_list", NOT_AN_ENTITY],
  ["a pragma", "PRAGMA table_info(entity_film)", ONLY_READS],
  ["a write", "DELETE FROM entity_film", ONLY_READS],
  ["a new table", "CREATE TEMP TABLE copy (id)", ONLY_READS],
  ["a table that goes", "DROP TABLE entity_film", ONLY_READS],
  ["another database", "ATTACH ':memory:' AS other", ONLY_READS],
  ["a copy of the database", "VACUUM INTO '/nonexistent/copy.db'", "cannot VACUUM"],
  ["an extension", "SELECT load_extension('x')", 'the function "load_extension"'],
  ["a second statement", "SELECT 1; DELETE FROM entity_film", "only one statement"],
  ["two columns with one name", "SELECT 1 AS id, 2 AS id", 'more than one column "id"'],
  ["a mistake", "SELECT nope FROM entity_film", "no such column: nope"],
  [
    "too many rows",
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i FROM n",
    "more than 5000 rows",
  ],
  ["too much text", "SELECT hex(zeroblob(2000000)) AS x", "more than 2000000 characters"],
];

/** The space has `film` and not `maker`. */
const outOfReach: Array<[what: string, query: string]> = [
  ["a table outside the space", "SELECT name FROM entity_maker"],
  ["it in a join", "SELECT name FROM entity_film JOIN entity_maker AS m ON m.id = maker_id"],
  [
    "it in a join that names no column",
    "SELECT released FROM entity_film NATURAL JOIN entity_maker",
  ],
  ["it in a subquery", "SELECT (SELECT max(name) FROM entity_maker) AS x FROM entity_film"],
  ["it in a condition", "SELECT id FROM entity_film WHERE EXISTS (SELECT 1 FROM entity_maker)"],
  [
    "it under the name of a table of the space",
    "WITH entity_film AS (SELECT name FROM entity_maker) SELECT * FROM entity_film",
  ],
  [
    "it in a join that SQLite leaves out",
    "SELECT released FROM entity_film LEFT JOIN ENTITY_MAKER AS m ON m.id = maker_id",
  ],
  [
    "it in such a join that names its column with USING",
    "SELECT released FROM entity_film LEFT JOIN entity_maker USING (id)",
  ],
  ["it after a UNION", "SELECT released FROM entity_film UNION ALL SELECT name FROM entity_maker"],
  ["who is in the space", "SELECT name FROM space_members"],
];

// One process answers all of these, as in the app.
layer(Layer.provideMerge(entityQueriesLayer, dbLayer))("reading entities", (it) => {
  it.effect("gives the rows of entities, and says which it read", () =>
    Effect.gen(function* () {
      const answer = yield* run(
        `WITH counted AS (
         SELECT maker_id, count(*) AS films, max(strftime('%Y', released)) AS latest
         FROM entity_film WHERE id >= ? GROUP BY maker_id
       )
       SELECT name, films, latest, (SELECT count(*) FROM counted) AS makers, ? || ' films' AS label
       FROM counted JOIN ENTITY_MAKER AS maker ON maker.id = maker_id ORDER BY films DESC`,
        1,
        7,
      );
      expect(answer).toStrictEqual({
        rows: [
          { name: "Ada", films: 2, latest: "2004", makers: 2, label: "7 films" },
          { name: "Bo", films: 1, latest: "2010", makers: 2, label: "7 films" },
        ],
        entities: ["film", "maker"],
      });
    }),
  );

  it.effect("says that it read an entity of which the query only names a column to join by", () =>
    Effect.gen(function* () {
      const answer = yield* run(
        "SELECT count(released) AS films FROM entity_film JOIN entity_maker USING (id)",
      );
      expect(answer).toStrictEqual({ rows: [{ films: 2 }], entities: ["film", "maker"] });
    }),
  );

  it.effect("says which entity it read when an index already has the answer", () =>
    Effect.gen(function* () {
      const answer = yield* run("SELECT count(*) AS films FROM entity_film WHERE maker_id = 1");
      expect(answer).toStrictEqual({ rows: [{ films: 2 }], entities: ["film"] });
    }),
  );

  it.effect("joins an entity with every row of a list in the query", () =>
    Effect.gen(function* () {
      const answer = yield* run(
        "WITH wanted(id) AS (VALUES (1), (9)) SELECT id, name FROM wanted FULL JOIN entity_maker USING (id) ORDER BY id",
      );
      expect(answer.rows).toStrictEqual([
        { id: 1, name: "Ada" },
        { id: 2, name: "Bo" },
        { id: 9, name: null },
      ]);
    }),
  );

  it.effect("reads the list in a JSON value", () =>
    Effect.gen(function* () {
      const answer = yield* run(
        "SELECT name, value FROM entity_maker JOIN json_each(?) WHERE entity_maker.id = 1",
        '["a", 2]',
      );
      expect(answer).toStrictEqual({
        rows: [
          { name: "Ada", value: "a" },
          { name: "Ada", value: 2 },
        ],
        entities: ["maker"],
      });
    }),
  );

  it.effect.each(refused)("refuses %s", ([, query, message]) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(run(query));
      expect(error).toMatchObject({ _tag: "QueryFailed", status: 400 });
      expect(error.message).toContain(message);
    }),
  );

  const shareFilm = queryDatabase((db) =>
    db.batch([
      db.insert(spaces).values({ id: "home", name: "Home" }),
      db.insert(spaceTables).values({ entityId: 2, spaceId: "home" }),
    ]),
  );

  it.effect("lets a guest read the tables of their space", () =>
    Effect.gen(function* () {
      yield* shareFilm;
      const films = "SELECT count(*) AS films FROM entity_film WHERE maker_id = 1";
      const answer = yield* runEntityQuery({ sql: films, params: [] }, { spaceId: "home" });
      expect(answer).toStrictEqual({ rows: [{ films: 2 }], entities: ["film"] });
      const other = runEntityQuery({ sql: films, params: [] }, { spaceId: "work" });
      expect((yield* Effect.flip(other)).message).toContain(NOT_AN_ENTITY);
    }),
  );

  it.effect.each(outOfReach)("refuses a guest %s", ([, statement]) =>
    Effect.gen(function* () {
      yield* shareFilm;
      yield* run(statement.replace("space_members", "entity_maker"));
      const asking = runEntityQuery({ sql: statement, params: [] }, { spaceId: "home" });
      expect((yield* Effect.flip(asking)).message).toContain(NOT_AN_ENTITY);
    }),
  );

  it.effect("ends the process of a query that takes too long, and answers the next one", () =>
    Effect.gen(function* () {
      const { processes } = yield* EntityQueries;
      const child = yield* Pool.use(processes, (idle) => Effect.succeed(idle));
      const exited = once(child, "exit");

      const asking = yield* Effect.forkChild(
        Effect.flip(
          run(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n",
          ),
        ),
      );
      while ((yield* Pool.stats(processes)).used === 0) {
        yield* Effect.promise(() => nextTurn());
      }
      yield* TestClock.adjust("5 seconds");

      const error = yield* Fiber.join(asking);
      expect(error.message).toContain("took longer than 5 seconds");
      expect(yield* Effect.promise(() => exited)).toStrictEqual([null, "SIGKILL"]);
      expect((yield* run("SELECT count(*) AS films FROM entity_film")).rows).toStrictEqual([
        { films: 3 },
      ]);
    }),
  );

  it.effect("names the entity when listing its rows takes too long", () =>
    Effect.gen(function* () {
      const { processes } = yield* EntityQueries;
      yield* Pool.use(processes, (idle) => Effect.sync(() => idle.kill("SIGSTOP")));

      const listing = yield* Effect.forkChild(Effect.flip(listRows("film")));
      while ((yield* Pool.stats(processes)).used === 0) {
        yield* Effect.promise(() => nextTurn());
      }
      yield* TestClock.adjust("5 seconds");

      expect((yield* Fiber.join(listing)).message).toBe(
        'Reading the rows of "film" took too long, so it was stopped',
      );
    }),
  );

  it.effect("lists a row that is longer than the answer to a query may be", () =>
    Effect.gen(function* () {
      const name = "x".repeat(2_100_000);
      yield* insertRows("maker", [{ name }]);

      expect(yield* listRows("maker", { filters: { id: 3 } })).toStrictEqual([{ id: 3, name }]);
    }),
  );
});
