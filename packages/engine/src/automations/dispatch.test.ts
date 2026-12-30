import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { automations, jobs } from "@clanki/db/schema";
import type { AutomationStep, FilterClause } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import { createEntity } from "@clanki/ontology/entities";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import { insertRows, listRows } from "@clanki/ontology/rows";
import type { OntologyEventSource, RowValues } from "@clanki/contracts/ontology/types";
import { RowSource } from "@clanki/ontology/write-context";
import { createTestUser, setUpTestDatabase, runWithDb } from "@clanki/db/testing";

import { subscribeAutomationsToRowEvents } from "./dispatch.ts";
import {
  createAutomation as createWithTools,
  deleteAutomation,
  requireAutomation,
} from "./registry.ts";
import { findLatestAutomationRun, listAutomationRuns } from "./runs.ts";
import { nothingConnected } from "../testing/connected-tools.ts";

const NOTHING = { getStatements: () => [], topics: [] };
const userId = "user-1";
const onError = vi.fn<ReportError>();
const database = setUpTestDatabase();
let automationId: number;

const createAutomation = (...args: Parameters<typeof createWithTools>) =>
  createWithTools(...args).pipe(Effect.provide(nothingConnected));

beforeEach(async () => {
  onError.mockClear();
  subscribeAutomationsToRowEvents(onError);
  await createTestUser(database.db);
  await runWithDb(
    createEntity({ name: "order", columns: [{ name: "title", type: "text", required: true }] }),
  );
  const automation = await runWithDb(
    createAutomation(userId, {
      name: "On order",
      modelChoice: { provider: "claude", model: null },
      enabled: true,
      definition: {
        version: 1,
        trigger: {
          type: "row.created",
          entity: "order",
          filter: { all: [{ field: "title", op: "contains", value: "book" }] },
        },
        steps: [{ key: "notify", type: "webhook", method: "POST", url: "http://127.0.0.1:1/" }],
      },
    }),
  );
  automationId = automation.id;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const insertOrders = (source: OntologyEventSource, ...titles: string[]) =>
  runWithDb(
    insertRows(
      "order",
      titles.map((title) => ({ title })),
    ).pipe(Effect.provideService(RowSource, source)),
  );

it("stores a run and its job for each matching row", async () => {
  const source: OntologyEventSource = { type: "api", userId };
  await insertOrders(source, "book", "lamp", "notebook");

  const runs = await runWithDb(listAutomationRuns(automationId, { limit: 10 }));
  expect(runs).toMatchObject([
    { trigger: { type: "row.created", entity: "order", rowId: 3 }, startedAt: null },
    { trigger: { type: "row.created", entity: "order", rowId: 1 }, startedAt: null },
  ]);
  expect(await runWithDb(findLatestAutomationRun(automationId))).toMatchObject({
    triggerSnapshot: { rowId: 3, source, row: { id: 3, title: "notebook" } },
  });
  expect(await database.db.$count(jobs)).toBe(2);
});

it.each<[string, FilterClause["op"], RowValues[string], number[]]>([
  ["is no", "eq", false, [2]],
  ["is not yes", "neq", true, [2, 3]],
  ["is 0, as in SQL", "eq", 0, [2]],
])("starts for the rows where a yes/no column %s", async (_, op, value, expected) => {
  const delivered = { name: "delivered", type: "boolean" as const, required: false };
  await runWithDb(createEntity({ name: "parcel", columns: [delivered] }));
  const filter = { all: [{ field: "delivered", op, value }] };
  const steps = [
    { key: "add", type: "insert_row" as const, entity: "order", values: { title: "Lamp" } },
  ];
  const { id } = await runWithDb(
    createAutomation(userId, {
      name: "On parcel",
      modelChoice: { provider: "claude", model: null },
      enabled: true,
      definition: { version: 1, trigger: { type: "row.created", entity: "parcel", filter }, steps },
    }),
  );

  await runWithDb(
    insertRows("parcel", [{ delivered: true }, { delivered: false }, { delivered: null }]).pipe(
      Effect.provideService(RowSource, { type: "api", userId }),
    ),
  );

  const runs = await runWithDb(listAutomationRuns(id, { limit: 10 }));
  const rowIds = runs.map(({ trigger }) => trigger.type !== "schedule" && trigger.rowId);
  expect(rowIds.toReversed()).toStrictEqual(expected);
});

it("compares a row with the day of the event where the user is", async () => {
  vi.stubEnv("TZ", "America/New_York");
  // Still the 30th in New York.
  vi.useFakeTimers({ now: Date.parse("2026-12-31T02:00Z"), toFake: ["Date"] });
  const columns = [{ name: "due", type: "date" as const, required: false }];
  await runWithDb(createEntity({ name: "parcel", columns }));
  const filter = { all: [{ field: "due", op: "eq" as const, value: "{{today}}" }] };
  const steps = [
    { key: "add", type: "insert_row" as const, entity: "order", values: { title: "Lamp" } },
  ];
  const { id } = await runWithDb(
    createAutomation(userId, {
      name: "On parcel",
      modelChoice: { provider: "claude", model: null },
      enabled: true,
      definition: { version: 1, trigger: { type: "row.created", entity: "parcel", filter }, steps },
    }),
  );

  await runWithDb(
    insertRows("parcel", [{ due: "2026-12-30" }, { due: "2026-12-31" }]).pipe(
      Effect.provideService(RowSource, { type: "api", userId }),
    ),
  );

  const runs = await runWithDb(listAutomationRuns(id, { limit: 10 }));
  expect(runs).toMatchObject([{ trigger: { rowId: 1 } }]);
});

it("gives the runs of one automation in pages, newest first", async () => {
  const { name, definition, modelChoice } = await runWithDb(
    requireAutomation(automationId, userId),
  );
  await runWithDb(createAutomation(userId, { name, definition, modelChoice, enabled: true }));
  await insertOrders({ type: "api", userId }, "book 1", "book 2", "book 3");
  const listRowIds = async (beforeId?: number) => {
    const page = { limit: 2, ...(beforeId !== undefined && { beforeId }) };
    const runs = await runWithDb(listAutomationRuns(automationId, page));
    const rowIds = runs.map(({ trigger }) => trigger.type !== "schedule" && trigger.rowId);
    return { rowIds, last: runs.at(-1)?.id };
  };

  const newest = await listRowIds();
  expect(newest.rowIds).toStrictEqual([3, 2]);
  expect((await listRowIds(newest.last)).rowIds).toStrictEqual([1]);
});

it("does not start automations for rows that an automation wrote", async () => {
  await insertOrders({ type: "automation", userId, automationRunId: 1 }, "book");

  expect(await runWithDb(listAutomationRuns(automationId, { limit: 10 }))).toStrictEqual([]);
});

it("does not start an automation that filters on an unknown column", async () => {
  const trigger = {
    type: "row.created" as const,
    entity: "mail",
    filter: { all: [{ field: "sender", op: "neq" as const, value: "spam" }] },
  };
  const steps = [
    { key: "add", type: "insert_row" as const, entity: "order", values: { title: "Lamp" } },
  ];
  const { id } = await runWithDb(
    createAutomation(userId, {
      name: "On mail",
      modelChoice: { provider: "claude", model: null },
      enabled: true,
      definition: { version: 1, trigger, steps },
    }),
  );
  await runWithDb(createEntity({ name: "mail", columns: [] }));

  await runWithDb(
    insertRows("mail", [{}]).pipe(Effect.provideService(RowSource, { type: "api", userId })),
  );

  expect(await runWithDb(listAutomationRuns(id, { limit: 10 }))).toStrictEqual([]);
});

it.each(["automation_runs", "jobs"])(
  "saves neither the row nor the run when writing to %s fails",
  async (table) => {
    await database.db.run(
      sql.raw(`CREATE TRIGGER fail BEFORE INSERT ON ${table}
        BEGIN SELECT RAISE(ABORT, 'interrupted'); END`),
    );

    await expect(insertOrders({ type: "api", userId }, "book")).rejects.toThrow(/interrupted/);

    expect(await runWithDb(listRows("order"))).toStrictEqual([]);
    expect(await runWithDb(listAutomationRuns(automationId, { limit: 10 }))).toStrictEqual([]);
  },
);

it("saves the row and reports the error when automations cannot be read", async () => {
  await database.db
    .update(automations)
    .set({ definition: "{}" })
    .where(eq(automations.id, automationId));

  await insertOrders({ type: "api", userId }, "book");

  expect(await runWithDb(listRows("order"))).toHaveLength(1);
  expect(onError).toHaveBeenCalledOnce();
});

it("saves the row when a matching automation is deleted just before", async () => {
  // Runs after the automations were looked up, and before the row is written.
  subscribeToRowEvents("deletion", () =>
    deleteAutomation(automationId, userId).pipe(Effect.orDie, Effect.as(NOTHING)),
  );

  try {
    await insertOrders({ type: "api", userId }, "book");
  } finally {
    subscribeToRowEvents("deletion", () => Effect.succeed(NOTHING));
  }

  expect(await runWithDb(listRows("order"))).toHaveLength(1);
  expect(await runWithDb(listAutomationRuns(automationId, { limit: 10 }))).toStrictEqual([]);
});

it.each<[string, AutomationStep]>([
  ["add rows to", { key: "a", type: "insert_row", entity: "mail", values: { subject: "A" } }],
  [
    "change managed columns of",
    { key: "a", type: "update_row", entity: "mail", rowId: 1, values: { subject: "A" } },
  ],
])("refuses an automation that would %s the table of an integration", async (_, step) => {
  const columns = [{ name: "subject", type: "text" as const, required: true }];
  await runWithDb(createEntity({ name: "mail", columns }, { managedBy: "gmail" }));

  await expect(
    runWithDb(
      createAutomation(userId, {
        name: "On order",
        modelChoice: { provider: "claude", model: null },
        enabled: true,
        definition: {
          version: 1,
          trigger: { type: "row.created", entity: "order" },
          steps: [step],
        },
      }),
    ),
  ).rejects.toMatchObject({ code: "integration_managed" });
});
