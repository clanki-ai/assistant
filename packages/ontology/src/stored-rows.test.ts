import { sql } from "drizzle-orm";
import { assert, afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { integrationExternalIds, integrations } from "@clanki/db/schema";
import { createTestUser, openTestDatabase } from "@clanki/db/testing";
import { trustRows } from "@clanki/db/trust-rows";

import { createEntity, updateEntity } from "./entities.ts";
import { subscribeToRowEvents } from "./events.ts";
import { createLink } from "./links.ts";
import {
  deleteRow,
  deleteRowByExternalKey,
  insertRows,
  listRows,
  updateRow,
  upsertRow,
} from "./rows.ts";
import type { OntologyEvent } from "@clanki/contracts/ontology/types";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let events: OntologyEvent[];

beforeEach(async () => {
  database = await openTestDatabase();
  events = [];
  subscribeToRowEvents("test", (event) => {
    events.push(event);
    return Promise.resolve([]);
  });
});
afterEach(() => database.dispose());

const failToStore = () =>
  Promise.resolve([database.db.run(sql`INSERT INTO missing_table VALUES (1)`)]);

describe("rows in the database", () => {
  it("inserts several rows without values", async () => {
    await createEntity({ name: "tick", columns: [] });

    expect(await insertRows("tick", [{}, {}, {}])).toStrictEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it("leaves out optional columns named like a property of every object", async () => {
    await createEntity({
      name: "car",
      columns: [{ name: "constructor", type: "text", required: false }],
    });

    expect(await insertRows("car", [{}])).toStrictEqual([{ id: 1, constructor: null }]);
  });

  it("does not reuse the id of a deleted row", async () => {
    await createEntity({ name: "tick", columns: [] });
    await insertRows("tick", [{}, {}]);
    await deleteRow("tick", 2);

    expect(await insertRows("tick", [{}])).toStrictEqual([{ id: 3 }]);
  });

  it("gives rows that are inserted at the same time their own ids", async () => {
    await createEntity({ name: "tick", columns: [] });

    const inserted = await Promise.all(
      Array.from({ length: 5 }, () => insertRows("tick", [{}, {}])),
    );

    expect(new Set(inserted.flat().map((row) => row.id)).size).toBe(10);
  });

  it("rejects dangling links and protects linked rows", async () => {
    await createEntity({ name: "author", columns: [] });
    await createEntity({ name: "book", columns: [] });
    await createLink({ source: "book", target: "author", linkName: "written_by", required: false });
    const [author] = await insertRows("author", [{}]);
    assert(author);

    await expect(insertRows("book", [{ written_by_id: 99 }])).rejects.toMatchObject({
      code: "foreign_key_not_found",
    });
    await insertRows("book", [{ written_by_id: author.id }]);
    await expect(deleteRow("author", author.id)).rejects.toMatchObject({
      code: "row_referenced",
    });
  });
});

describe("row events", () => {
  it("carry the complete row as it is stored", async () => {
    await createEntity({
      name: "film",
      columns: [
        { name: "title", type: "text", required: true },
        { name: "score", type: "real", required: false },
        { name: "seen", type: "boolean", required: false },
        { name: "notes", type: "text", required: false },
      ],
    });

    const created = await insertRows("film", [
      { title: "Alien", score: 9, seen: true },
      { title: "Heat", notes: "long" },
    ]);
    const updated = await updateRow("film", 1, { seen: false });
    const stored = await listRows("film");
    await deleteRow("film", 1);

    expect(events.map(({ type, rowId, row }) => ({ type, rowId, row }))).toStrictEqual([
      { type: "row.created", rowId: 1, row: created[0] },
      { type: "row.created", rowId: 2, row: created[1] },
      { type: "row.updated", rowId: 1, row: updated },
      { type: "row.deleted", rowId: 1, row: stored[0] },
    ]);
    expect(created[0]).toStrictEqual({ id: 1, title: "Alien", score: 9, seen: 1, notes: null });
  });

  it.each<[string, () => Promise<unknown>]>([
    ["insert", () => insertRows("film", [{ title: "Heat" }])],
    ["update", () => updateRow("film", 1, { title: "Aliens" })],
    ["delete", () => deleteRow("film", 1)],
  ])("undo the %s when a subscriber's statement fails", async (_, write) => {
    await createEntity({
      name: "film",
      columns: [{ name: "title", type: "text", required: true }],
    });
    await insertRows("film", [{ title: "Alien" }]);
    subscribeToRowEvents("test", failToStore);

    await expect(write()).rejects.toThrow(/no such table: missing_table/);

    expect(await listRows("film")).toStrictEqual([{ id: 1, title: "Alien" }]);
  });

  it("keep a row and its external id together", async () => {
    const userId = await createTestUser(database.db);
    await database.db.insert(integrations).values({
      userId,
      type: "gmail",
      displayName: "Gmail",
      status: "connected",
      config: "{}",
      contractVersion: 1,
    });
    await createEntity({
      name: "film",
      columns: [{ name: "title", type: "text", required: true }],
    });
    const key = { integrationId: 1, externalKind: "message", externalId: "m1" };
    const externalIds = () => database.db.$count(integrationExternalIds);

    await upsertRow("film", { title: "Alien" }, key);
    expect(await upsertRow("film", { title: "Aliens" }, key)).toStrictEqual({
      row: { id: 1, title: "Aliens" },
      created: false,
    });

    subscribeToRowEvents("test", failToStore);
    await expect(
      upsertRow("film", { title: "Heat" }, { ...key, externalId: "m2" }),
    ).rejects.toThrow(/no such table: missing_table/);
    await expect(deleteRowByExternalKey("film", key)).rejects.toThrow(
      /no such table: missing_table/,
    );

    expect(await listRows("film")).toStrictEqual([{ id: 1, title: "Aliens" }]);
    expect(await externalIds()).toBe(1);
  });
});

describe("names of entities", () => {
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
      await expect(listRows(name)).rejects.toMatchObject({ code: "entity_not_found" });
      await expect(insertRows(name, [{}])).rejects.toMatchObject({ code: "entity_not_found" });
      const internal = sql.identifier(name);
      const count = () => db.all(sql`SELECT count(*) FROM ${internal}`);

      await createEntity({ name, columns: [{ name: "note", type: "text", required: false }] });
      const before = await count();
      await insertRows(name, [{ note: "a" }, { note: "b" }]);
      await updateRow(name, 1, { note: "c" });
      await deleteRow(name, 2);

      expect(await listRows(name)).toStrictEqual([{ id: 1, note: "c" }]);
      expect(await count()).toStrictEqual(before);
    }
  });

  it.each(["select", 'we"ird', "it's; DROP TABLE jobs --", "ünï code", "sqlite_x"])(
    "can be %s",
    async (name) => {
      await createEntity({ name, columns: [] });
      await createEntity({ name: `${name} 2`, columns: [] });
      await createLink({ source: `${name} 2`, target: name, linkName: "parent", required: false });
      await updateEntity({
        name,
        addColumns: [{ name: "note", type: "text", required: false }],
      });

      await insertRows(name, [{ note: "a" }]);
      await insertRows(`${name} 2`, [{ parent_id: 1 }]);

      expect(await listRows(name, { filters: { note: "a" } })).toStrictEqual([
        { id: 1, note: "a" },
      ]);
      await expect(deleteRow(name, 1)).rejects.toMatchObject({ code: "row_referenced" });
    },
  );
});
