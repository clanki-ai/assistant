import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Database } from "@clanki/db/service";
import { integrationExternalIds, integrations, ontologyEntities } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase, runWithDb } from "@clanki/db/testing";
import { trustRows } from "@clanki/db/raw-sql";

import { createEntity, getEntityByName, updateEntity } from "./entities.ts";
import { subscribeToRowEvents } from "./events.ts";
import { getEntityColumns } from "./introspect.ts";
import { createLink } from "./links.ts";
import {
  deleteRow,
  deleteRowByExternalKey,
  insertRows,
  listRows,
  updateRow,
  upsertRow,
} from "./rows.ts";
import type { OntologyEvent, UpdateEntityInput } from "@clanki/contracts/ontology/types";

const database = setUpTestDatabase();
let events: OntologyEvent[];

beforeEach(() => {
  events = [];
  subscribeToRowEvents("test", (event) => {
    events.push(event);
    return Effect.succeed({ getStatements: () => [], topics: [] });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const failToStore = () =>
  Effect.succeed({
    getStatements: (db: Database) => [db.run(sql`INSERT INTO missing_table VALUES (1)`)],
    topics: [],
  });

const textColumn = (name: string) => ({ name, type: "text" as const, required: false });

describe("rows in the database", () => {
  it("knows a boolean column from an integer, and finds its rows", async () => {
    const seen = { name: "seen", type: "boolean" as const, required: false };
    await runWithDb(createEntity({ name: "film", columns: [seen] }));
    await runWithDb(insertRows("film", [{ seen: true }, { seen: false }]));

    expect(await runWithDb(getEntityColumns("film"))).toContainEqual({
      ...seen,
      description: null,
      isManaged: false,
    });
    for (const value of [true, 1]) {
      const rows = await runWithDb(listRows("film", { filters: { seen: value } }));
      expect(rows).toStrictEqual([{ id: 1, seen: 1 }]);
    }
  });

  it("leaves out optional columns named like a property of every object", async () => {
    await runWithDb(
      createEntity({
        name: "car",
        columns: [{ name: "constructor", type: "text", required: false }],
      }),
    );

    expect(await runWithDb(insertRows("car", [{}]))).toStrictEqual([{ id: 1, constructor: null }]);
  });

  it("lists the asked columns of the rows before an id, with the newest first", async () => {
    await runWithDb(
      createEntity({ name: "film", columns: [textColumn("title"), textColumn("plot")] }),
    );
    await runWithDb(
      insertRows("film", [
        { title: "Metropolis", plot: "Long" },
        { title: "Metropolis", plot: "Longer" },
        { title: "Nosferatu", plot: "Long" },
        { title: "Metropolis", plot: "Longest" },
      ]),
    );

    expect(
      await runWithDb(
        listRows("film", {
          columns: ["title"],
          beforeId: 4,
          order: "desc",
          filters: { title: "Metropolis" },
        }),
      ),
    ).toStrictEqual([
      { id: 2, title: "Metropolis" },
      { id: 1, title: "Metropolis" },
    ]);
    await expect(runWithDb(listRows("film", { columns: ["title", "secret"] }))).rejects.toThrow(
      'Unknown column "secret"',
    );
  });

  it("lists rows that sort the same by their id", async () => {
    await runWithDb(createEntity({ name: "film", columns: [textColumn("title")] }));
    await runWithDb(insertRows("film", [{ title: "M" }, { title: "M" }, { title: "A" }]));

    const options = { sort: "title", order: "desc", limit: 2 } as const;
    expect(await runWithDb(listRows("film", options))).toMatchObject([{ id: 2 }, { id: 1 }]);
  });

  it("does not reuse the id of a deleted row", async () => {
    await runWithDb(createEntity({ name: "tick", columns: [] }));
    await runWithDb(insertRows("tick", [{}, {}]));
    await runWithDb(deleteRow("tick", 2));

    expect(await runWithDb(insertRows("tick", [{}]))).toStrictEqual([{ id: 3 }]);
  });

  it("gives rows that are inserted at the same time their own ids", async () => {
    await runWithDb(createEntity({ name: "tick", columns: [] }));

    const inserted = await Promise.all(
      Array.from({ length: 5 }, () => runWithDb(insertRows("tick", [{}, {}]))),
    );

    expect(new Set(inserted.flat().map((row) => row.id)).size).toBe(10);
  });

  it("rejects dangling links and protects linked rows", async () => {
    await runWithDb(createEntity({ name: "author", columns: [] }));
    await runWithDb(createEntity({ name: "book", columns: [] }));
    await runWithDb(
      createLink({ source: "book", target: "author", linkName: "written_by", required: false }),
    );
    const [author] = await runWithDb(insertRows("author", [{}]));
    assert(author);

    await expect(runWithDb(insertRows("book", [{ written_by_id: 99 }]))).rejects.toMatchObject({
      code: "foreign_key_not_found",
    });
    await runWithDb(
      insertRows("book", [{ written_by_id: author.id }, { written_by_id: null }, {}]),
    );
    await expect(runWithDb(deleteRow("author", author.id))).rejects.toMatchObject({
      code: "row_referenced",
    });
  });

  it("are found by a link without reading the whole table", async () => {
    await runWithDb(createEntity({ name: "author", columns: [] }));
    await runWithDb(createEntity({ name: "book", columns: [] }));
    await runWithDb(
      createLink({ source: "book", target: "author", linkName: "written_by", required: false }),
    );

    const [step] = trustRows<{ detail: string }>(
      await database.db.all(
        sql`EXPLAIN QUERY PLAN SELECT * FROM entity_book WHERE written_by_id = 1`,
      ),
    );
    expect(step?.detail).toMatch(/^SEARCH entity_book USING (COVERING )?INDEX/u);
  });
});

describe("row events", () => {
  it("carry the complete row, with booleans instead of 1 and 0", async () => {
    await runWithDb(
      createEntity({
        name: "film",
        columns: [
          { name: "title", type: "text", required: true },
          { name: "score", type: "real", required: false },
          { name: "seen", type: "boolean", required: false },
          { name: "notes", type: "text", required: false },
        ],
      }),
    );

    const created = await runWithDb(
      insertRows("film", [
        { title: "Alien", score: 9, seen: true },
        { title: "Heat", notes: "long" },
      ]),
    );
    const updated = await runWithDb(updateRow("film", 1, { seen: false }));
    const stored = await runWithDb(listRows("film"));
    await runWithDb(deleteRow("film", 1));

    expect(events.map(({ type, rowId, row }) => ({ type, rowId, row }))).toStrictEqual([
      { type: "row.created", rowId: 1, row: { ...created[0], seen: true } },
      { type: "row.created", rowId: 2, row: created[1] },
      { type: "row.updated", rowId: 1, row: { ...updated, seen: false } },
      { type: "row.deleted", rowId: 1, row: { ...stored[0], seen: false } },
    ]);
    expect(created[0]).toStrictEqual({ id: 1, title: "Alien", score: 9, seen: 1, notes: null });
  });

  it("carry days and times as text that can be saved again unchanged", async () => {
    vi.stubEnv("TZ", "Asia/Kolkata");
    const columns = [
      { name: "due", type: "date" as const, required: false },
      { name: "arrival", type: "datetime" as const, required: false },
    ];
    await runWithDb(createEntity({ name: "parcel", columns }));
    const stored = await runWithDb(
      insertRows("parcel", [{ due: "2026-12-30", arrival: "2026-12-30T14:05" }, {}]),
    );

    const [first, empty] = events.map(({ row }) => row);
    expect(first).toStrictEqual({ id: 1, due: "2026-12-30", arrival: "2026-12-30T14:05:00+05:30" });
    expect(empty).toStrictEqual({ id: 2, due: null, arrival: null });
    const arrival = Date.parse("2026-12-30T08:35Z");
    expect(stored[0]).toStrictEqual({ id: 1, due: "2026-12-30", arrival });
    const filters = { due: "2026-12-30", arrival: "2026-12-30T08:35Z" };
    expect(await runWithDb(listRows("parcel", { filters }))).toStrictEqual([stored[0]]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["insert", () => runWithDb(insertRows("film", [{ title: "Heat" }]))],
    ["update", () => runWithDb(updateRow("film", 1, { title: "Aliens" }))],
    ["delete", () => runWithDb(deleteRow("film", 1))],
  ])("undo the %s when a subscriber's statement fails", async (_, write) => {
    await runWithDb(
      createEntity({
        name: "film",
        columns: [{ name: "title", type: "text", required: true }],
      }),
    );
    await runWithDb(insertRows("film", [{ title: "Alien" }]));
    subscribeToRowEvents("test", failToStore);

    await expect(write()).rejects.toThrow(/no such table: missing_table/);

    expect(await runWithDb(listRows("film"))).toStrictEqual([{ id: 1, title: "Alien" }]);
  });

  it("keep a row and its external id together", async () => {
    const userId = await createTestUser(database.db);
    await database.db.insert(integrations).values({
      userId,
      type: "gmail",
      status: "connected",
    });
    await runWithDb(
      createEntity({
        name: "film",
        columns: [{ name: "title", type: "text", required: true }],
      }),
    );
    const key = { integrationId: 1, externalKind: "message", externalId: "m1" };
    const externalIds = () => database.db.$count(integrationExternalIds);

    await runWithDb(upsertRow("film", { title: "Alien" }, key));
    expect(await runWithDb(upsertRow("film", { title: "Aliens" }, key))).toStrictEqual({
      row: { id: 1, title: "Aliens" },
      created: false,
    });

    subscribeToRowEvents("test", failToStore);
    await expect(
      runWithDb(upsertRow("film", { title: "Heat" }, { ...key, externalId: "m2" })),
    ).rejects.toThrow(/no such table: missing_table/);
    await expect(runWithDb(deleteRowByExternalKey("film", key))).rejects.toThrow(
      /no such table: missing_table/,
    );

    expect(await runWithDb(listRows("film"))).toStrictEqual([{ id: 1, title: "Aliens" }]);
    expect(await externalIds()).toBe(1);
  });
});

describe("entities and links that do not fit", () => {
  it.each<[string, () => Promise<unknown>, string]>([
    [
      "an entity with its own id",
      () => runWithDb(createEntity({ name: "actor", columns: [textColumn("id")] })),
      "reserved_column",
    ],
    [
      "a link in place of a column",
      () =>
        runWithDb(
          createLink({ source: "film", target: "studio", linkName: "made_by", required: false }),
        ),
      "column_exists",
    ],
    [
      "a required link from an entity with rows",
      () =>
        runWithDb(
          createLink({ source: "film", target: "studio", linkName: "shot_at", required: true }),
        ),
      "unsupported_modification",
    ],
  ])("refuses %s", async (_, change, code) => {
    await runWithDb(createEntity({ name: "studio", columns: [] }));
    await runWithDb(createEntity({ name: "film", columns: [textColumn("made_by_id")] }));
    await runWithDb(insertRows("film", [{}]));

    await expect(change()).rejects.toMatchObject({ code });
  });
});

const changeMail = (changes: Partial<UpdateEntityInput>) =>
  runWithDb(updateEntity({ name: "mail", addColumns: [], columnDescriptions: {}, ...changes }));

describe("the table of an integration", () => {
  const key = { integrationId: 1, externalKind: "message", externalId: "m1" };
  const note = { name: "note", type: "text" as const, required: false };

  beforeEach(async () => {
    const userId = await createTestUser(database.db);
    await database.db.insert(integrations).values({ userId, type: "gmail", status: "connected" });
    const columns = [{ name: "subject", type: "text" as const, required: true }];
    await runWithDb(createEntity({ name: "mail", columns }, { managedBy: "gmail" }));
    await runWithDb(createEntity({ name: "parcel", columns: [] }));
    await runWithDb(upsertRow("mail", { subject: "Hi" }, key));
  });

  it("keeps what others put in the columns that they added", async () => {
    await changeMail({ addColumns: [note] });
    await runWithDb(updateRow("mail", 1, { note: "Mine" }));
    await runWithDb(upsertRow("mail", { subject: "Hello" }, key));

    expect(await runWithDb(listRows("mail"))).toStrictEqual([
      { id: 1, subject: "Hello", note: "Mine" },
    ]);
  });

  it.each<[string, () => Promise<unknown>, string]>([
    ["a new row", () => runWithDb(insertRows("mail", [{ subject: "A" }])), "integration_managed"],
    ["a deletion", () => runWithDb(deleteRow("mail", 1)), "integration_managed"],
    [
      "a change of a managed column",
      () => runWithDb(updateRow("mail", 1, { subject: "A" })),
      "integration_managed",
    ],
    [
      "a required column, which it would not fill",
      () => changeMail({ addColumns: [{ ...note, required: true }] }),
      "unsupported_modification",
    ],
    [
      "a required link, which it would not fill",
      () =>
        runWithDb(
          createLink({ source: "mail", target: "parcel", linkName: "parcel", required: true }),
        ),
      "unsupported_modification",
    ],
    ["another description", () => changeMail({ description: "A" }), "integration_managed"],
    [
      "another description of a managed column",
      () => changeMail({ columnDescriptions: { subject: "A" } }),
      "integration_managed",
    ],
  ])("refuses %s", async (_, attempt, code) => {
    await expect(attempt()).rejects.toMatchObject({ code });
  });
});

describe("descriptions", () => {
  it("can be given with a table and changed later, also for columns without one", async () => {
    await runWithDb(
      createEntity({
        name: "film",
        description: "Seen",
        columns: [textColumn("title"), { ...textColumn("year"), description: "As 1927" }],
      }),
    );
    const { description, columns } = await runWithDb(
      updateEntity({
        name: "film",
        addColumns: [{ ...textColumn("maker"), description: "The director" }],
        columnDescriptions: { title: "The original one" },
      }),
    );

    expect(description).toBe("Seen");
    expect(columns.map((column) => [column.name, column.description])).toStrictEqual([
      ["id", null],
      ["title", "The original one"],
      ["year", "As 1927"],
      ["maker", "The director"],
    ]);
    await expect(
      runWithDb(updateEntity({ name: "film", addColumns: [], columnDescriptions: { plot: "?" } })),
    ).rejects.toMatchObject({ code: "unknown_column" });
  });
});

describe("names of entities", () => {
  it("can change without the table, its rows and its links", async () => {
    await runWithDb(createEntity({ name: "author", columns: [textColumn("name")] }));
    await runWithDb(createEntity({ name: "book", columns: [textColumn("title")] }));
    const link = { source: "book", target: "author", linkName: "written_by", required: false };
    await runWithDb(createLink(link));
    await runWithDb(insertRows("author", [{ name: "Ada" }]));
    await runWithDb(insertRows("book", [{ title: "One", written_by_id: 1 }, { title: "Two" }]));
    await runWithDb(deleteRow("book", 2));

    await database.db.update(ontologyEntities).set({ name: sql`'my_' || name` });

    const added = { name: "note", type: "text" as const, required: false };
    const changed = await runWithDb(
      updateEntity({ name: "my_book", addColumns: [added], columnDescriptions: { title: "Its" } }),
    );
    expect(changed).not.toHaveProperty("tableName");
    expect(changed.columns.map(({ name, description }) => [name, description])).toStrictEqual([
      ["id", null],
      ["title", "Its"],
      ["written_by_id", null],
      ["note", null],
    ]);
    await runWithDb(updateRow("my_book", 1, { note: "Good" }));
    await runWithDb(insertRows("my_book", [{ title: "Three", written_by_id: 1 }]));
    await runWithDb(createEntity({ name: "shop", columns: [] }));
    await runWithDb(
      createLink({ source: "my_book", target: "shop", linkName: "shop", required: false }),
    );
    expect(await runWithDb(listRows("my_book"))).toStrictEqual([
      { id: 1, title: "One", written_by_id: 1, note: "Good", shop_id: null },
      { id: 3, title: "Three", written_by_id: 1, note: null, shop_id: null },
    ]);
    await expect(runWithDb(deleteRow("my_author", 1))).rejects.toMatchObject({
      code: "row_referenced",
      message: "Row with id 1 is referenced by my_book.written_by_id",
    });
    await expect(runWithDb(listRows("book"))).rejects.toMatchObject({ code: "entity_not_found" });
  });

  it("give a new entity no table that exists already", async () => {
    await runWithDb(createEntity({ name: "book", columns: [textColumn("title")] }));
    await runWithDb(insertRows("book", [{ title: "One" }]));
    await database.db.update(ontologyEntities).set({ name: "novel" });

    await expect(runWithDb(createEntity({ name: "book", columns: [] }))).rejects.toThrow(
      /ontology_entities.table_name/,
    );

    expect(await runWithDb(getEntityByName("book"))).toBeUndefined();
    expect(await runWithDb(listRows("novel"))).toStrictEqual([{ id: 1, title: "One" }]);
  });

  it("can be those of internal tables, without reaching them", async () => {
    const { db } = database;
    const tables = await db.all(
      // Not the one where every first insert into an entity adds its last row id.
      sql`SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> 'sqlite_sequence'`,
    );
    const names = [
      ...trustRows<{ name: string }>(tables).map(({ name }) => name),
      "sqlite_master",
      "sqlite_schema",
    ];
    expect(new Set(names)).toContain("stored_credentials");

    for (const name of names) {
      await expect(runWithDb(listRows(name))).rejects.toMatchObject({ code: "entity_not_found" });
      await expect(runWithDb(insertRows(name, [{}]))).rejects.toMatchObject({
        code: "entity_not_found",
      });
      const internal = sql.identifier(name);
      const count = () => db.all(sql`SELECT count(*) FROM ${internal}`);

      await runWithDb(
        createEntity({ name, columns: [{ name: "note", type: "text", required: false }] }),
      );
      const before = await count();
      await runWithDb(insertRows(name, [{ note: "a" }, { note: "b" }]));
      await runWithDb(updateRow(name, 1, { note: "c" }));
      await runWithDb(deleteRow(name, 2));

      expect(await runWithDb(listRows(name))).toStrictEqual([{ id: 1, note: "c" }]);
      expect(await count()).toStrictEqual(before);
    }
  });

  it.each(["select", 'we"ird', "it's; DROP TABLE jobs --", "ünï code", "sqlite_x"])(
    "can be %s",
    async (name) => {
      await runWithDb(createEntity({ name, columns: [] }));
      await runWithDb(createEntity({ name: `${name} 2`, columns: [] }));
      await runWithDb(
        createLink({ source: `${name} 2`, target: name, linkName: "parent", required: false }),
      );
      await runWithDb(
        updateEntity({
          name,
          addColumns: [{ name: "note", type: "text", required: false }],
          columnDescriptions: {},
        }),
      );

      await runWithDb(insertRows(name, [{ note: "a" }]));
      await runWithDb(insertRows(`${name} 2`, [{ parent_id: 1 }]));

      expect(await runWithDb(listRows(name, { filters: { note: "a" } }))).toStrictEqual([
        { id: 1, note: "a" },
      ]);
      await expect(runWithDb(deleteRow(name, 1))).rejects.toMatchObject({ code: "row_referenced" });
    },
  );
});
