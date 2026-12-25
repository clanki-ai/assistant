import { chmodSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { user } from "#/db/auth-schema.ts";
import { automations } from "#/db/schema.ts";
import { createEntity } from "#/lib/ontology/entities.ts";
import { createLink } from "#/lib/ontology/links.ts";
import { deleteRow, insertRows, listRows } from "#/lib/ontology/rows.ts";
import { createTestUser, openTestDatabase } from "#/test/database.ts";

let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeEach(async () => {
  database = await openTestDatabase();
});
afterEach(() => database.dispose());

describe("local database", () => {
  it("keeps data when the server starts again", async () => {
    await createEntity({
      name: "book",
      columns: [{ name: "title", type: "text", required: true }],
    });
    await insertRows("book", [{ title: "Dune" }]);

    await database.reopen();

    expect(await listRows("book")).toEqual([{ id: 1, title: "Dune" }]);
  });

  it("returns values of a column named length", async () => {
    await createEntity({
      name: "film",
      columns: [
        { name: "title", type: "text", required: true },
        { name: "length", type: "integer", required: false },
      ],
    });

    expect(await insertRows("film", [{ title: "Alien", length: 117 }])).toEqual([
      { id: 1, title: "Alien", length: 117 },
    ]);
    expect(await listRows("film")).toEqual([{ id: 1, title: "Alien", length: 117 }]);
  });

  it("inserts several rows without values", async () => {
    await createEntity({ name: "tick", columns: [] });

    expect(await insertRows("tick", [{}, {}, {}])).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it("rejects dangling links and protects linked rows", async () => {
    await createEntity({ name: "author", columns: [] });
    await createEntity({ name: "book", columns: [] });
    await createLink({ source: "book", target: "author", linkName: "written_by", required: false });
    const [author] = await insertRows("author", [{}]);

    await expect(insertRows("book", [{ written_by_id: 99 }])).rejects.toMatchObject({
      code: "foreign_key_not_found",
    });
    await insertRows("book", [{ written_by_id: Number(author.id) }]);
    await expect(deleteRow("author", Number(author.id))).rejects.toMatchObject({
      code: "row_referenced",
    });
  });

  it.each(["user", "jobs", "ontology_entities", "sqlite_stats"])(
    "does not let an entity take the internal table name %s",
    async (name) => {
      await expect(createEntity({ name, columns: [] })).rejects.toMatchObject({
        code: "reserved_entity",
        status: 400,
      });
    },
  );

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
