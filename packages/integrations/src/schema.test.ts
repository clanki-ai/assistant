import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { EntityColumn } from "@clanki/contracts/ontology/types";
import { trustRows } from "@clanki/db/raw-sql";
import { integrations } from "@clanki/db/schema";
import { createTestUser, runWithDb, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity, updateEntity } from "@clanki/ontology/entities";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { createLink } from "@clanki/ontology/links";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";

import type { IntegrationContract } from "./contracts/types.ts";
import { updateIntegrationTables } from "./index.ts";

const database = setUpTestDatabase();
const RECEIVED = Date.parse("2026-12-30T11:17:00Z");
const key = (externalId: string) => ({ integrationId: 1, externalKind: "message", externalId });

let events: Array<[type: string, receivedAt: unknown]>;

beforeEach(async () => {
  vi.stubEnv("TZ", "Europe/Amsterdam");
  events = [];
  subscribeToRowEvents("test", ({ type, row }) =>
    Effect.sync(() => {
      events.push([type, row.received_at]);
      return { getStatements: () => [], topics: [] };
    }),
  );
  await createTestUser(database.db);
  await database.db
    .insert(integrations)
    .values({ id: 1, userId: "user-1", type: "gmail", status: "connected" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const before: EntityColumn[] = [
  { name: "subject", type: "text", required: true },
  { name: "received_at", type: "integer", required: true },
];
const options = (type: IntegrationContract["type"], contractVersion: number) => ({
  managedBy: type,
  contractVersion,
});

const readTypes = async (entity: string) =>
  Object.fromEntries(
    (await runWithDb(getEntityColumns(entity))).map(({ name, type, required }) => [
      name,
      `${type}${required ? "" : "?"}`,
    ]),
  );
const readAll = () =>
  database.db.all(
    sql`SELECT *, typeof(received_at) AS stored, (SELECT seq FROM sqlite_sequence WHERE name = 'entity_email_2') AS seq FROM entity_email_2 ORDER BY id`,
  );
const readSchema = async () =>
  trustRows<{ name: string; sql: string }>(
    await database.db.all(
      sql`SELECT name, sql FROM sqlite_schema WHERE tbl_name GLOB 'entity_*' ORDER BY name`,
    ),
  );

it("gives the moments of an older mail table their type, and keeps all else", async () => {
  // One that the user made, which only has the name.
  await runWithDb(createEntity({ name: "email", columns: before }));
  await runWithDb(createEntity({ name: "shop", columns: [] }));
  await runWithDb(
    createEntity(
      { name: "email_2", columns: before },
      { ...options("gmail", 4), indexes: ["received_at"] },
    ),
  );
  await runWithDb(
    updateEntity({
      name: "email_2",
      addColumns: [{ name: "seen_at", type: "integer", required: false }],
      columnDescriptions: {},
    }),
  );
  await runWithDb(
    createLink({ source: "email_2", target: "shop", linkName: "shop", required: false }),
  );
  for (const [subject, received_at] of [
    ["No date", 0],
    ["Parcel", RECEIVED],
    ["Gone", RECEIVED],
  ] as const) {
    await runWithDb(upsertRow("email_2", { subject, received_at }, key(subject)));
  }
  await runWithDb(deleteRowByExternalKey("email_2", key("Gone")));
  const rows = await readAll();
  const names = (await readSchema()).map(({ name }) => name);
  events = [];

  await runWithDb(updateIntegrationTables);
  expect(await readTypes("email_2")).toStrictEqual({
    id: "integer",
    subject: "text",
    received_at: "datetime",
    seen_at: "integer?",
    shop_id: "integer?",
  });
  expect(await readTypes("email")).toMatchObject({ received_at: "integer" });
  expect(await readAll()).toStrictEqual(rows);
  const schema = await readSchema();
  expect(schema.map(({ name }) => name)).toStrictEqual(names);
  expect(events).toStrictEqual([]);

  await runWithDb(updateIntegrationTables);
  expect(await readSchema()).toStrictEqual(schema);

  await runWithDb(
    upsertRow("email_2", { subject: "Changed", received_at: RECEIVED }, key("Parcel")),
  );
  expect(events).toStrictEqual([["row.updated", "2026-12-30T12:17:00+01:00"]]);
});
