import { sql } from "drizzle-orm";
import { expect, it } from "vite-plus/test";

import { openTestDatabase } from "./testing/database.ts";

it("gives nothing of Clanki itself a name with the prefix", async () => {
  const database = await openTestDatabase();
  try {
    expect(
      await database.db.all(sql`SELECT name FROM sqlite_schema WHERE name GLOB 'entity_*'`),
    ).toStrictEqual([]);
  } finally {
    database.dispose();
  }
});
