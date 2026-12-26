import { eq } from "drizzle-orm";
import { assert, afterEach, beforeEach, expect, it } from "vite-plus/test";

import { openTestDatabase } from "./testing/database.ts";

import { createCredentialStore } from "./credentials.ts";
import { storedCredentials } from "./schema.ts";

const createSecret = (text: string) => ({ find: () => text, findOrCreate: () => text });
let database: Awaited<ReturnType<typeof openTestDatabase>>;
const store = createCredentialStore(createSecret("first"));

async function save(kind: string, value: string): Promise<string> {
  const { id, insert } = store.create(kind, value);
  await insert;
  return id;
}

beforeEach(async () => {
  database = await openTestDatabase();
});
afterEach(() => database.dispose());

it("returns what was stored, and stores it unreadable", async () => {
  const id = await save("mail", "hunter2 ü");
  const other = await save("mail", "hunter2 ü");

  expect(await store.read(id)).toBe("hunter2 ü");
  const rows = await database.db.select().from(storedCredentials);
  expect(rows.map((row) => row.sealed.includes("hunter2"))).toStrictEqual([false, false]);
  expect(rows[0]?.sealed.equals(rows[1]?.sealed ?? Buffer.alloc(0))).toBe(false);

  await Promise.all(store.remove(id));
  await expect(store.read(id)).rejects.toThrow("does not exist");
  expect(await store.read(other)).toBe("hunter2 ü");
});

it("refuses another key, and a value that was changed or moved from another row", async () => {
  const id = await save("mail", "first value");
  const other = await save("mail", "other value");
  const refusal = "encrypted with another key";

  await expect(createCredentialStore(createSecret("second")).read(id)).rejects.toThrow(refusal);

  const isOther = eq(storedCredentials.id, other);
  const [row] = await database.db.select().from(storedCredentials).where(isOther);
  assert(row);
  const update = (sealed: Buffer) =>
    database.db.update(storedCredentials).set({ sealed }).where(eq(storedCredentials.id, id));
  await update(row.sealed);
  await expect(store.read(id)).rejects.toThrow(refusal);
  await update(Buffer.from("short"));
  await expect(store.read(id)).rejects.toThrow(refusal);
});
