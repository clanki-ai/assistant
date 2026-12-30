import { expect, it } from "@effect/vitest";
import { asc } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { afterEach, assert, beforeEach, vi } from "vite-plus/test";

import type { AutomationStep } from "@clanki/contracts/automations/types";
import type { RowValues } from "@clanki/contracts/ontology/types";
import { automationRuns } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import {
  createTestUser,
  runWithDb,
  setUpTestDatabase,
  testServices as databaseServices,
} from "@clanki/db/testing";
import { createEntity, updateEntity } from "@clanki/ontology/entities";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import { insertRows, listRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { NonRetryableJobError } from "../jobs/index.ts";
import { createAutomation } from "./registry.ts";
import { automationsWith, handleRun } from "../testing/automations.ts";
import { nothingConnected } from "../testing/connected-tools.ts";

const testServices = Layer.merge(automationsWith(), nothingConnected).pipe(
  Layer.provideMerge(databaseServices),
);
const textColumn = (name: string) => ({ name, type: "text" as const, required: false });

const database = setUpTestDatabase();
let userId: string;

beforeEach(async () => {
  userId = await createTestUser(database.db);
  const columns = [textColumn("code"), textColumn("sender")];
  await runWithDb(createEntity({ name: "mail", columns }));
  await runWithDb(createEntity({ name: "parcel", columns: [...columns, textColumn("title")] }));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const runsForMails = Effect.fnUntraced(function* (step: AutomationStep, mails: RowValues[]) {
  const { id } = yield* createAutomation(userId, {
    name: "On mail",
    modelChoice: { provider: "claude", model: null },
    enabled: true,
    definition: { version: 1, trigger: { type: "row.created", entity: "mail" }, steps: [step] },
  });
  yield* insertRows("mail", mails).pipe(Effect.provideService(RowSource, { type: "api", userId }));
  const runs = yield* query((db) =>
    db
      .select({ eventId: automationRuns.eventId })
      .from(automationRuns)
      .orderBy(asc(automationRuns.id)),
  );
  return runs.map(({ eventId }) => handleRun({ automationId: id, eventId }).execute);
});

const upsertParcel = (matchOn: RowValues): AutomationStep => ({
  key: "save",
  type: "upsert_row",
  entity: "parcel",
  matchOn,
  values: { title: "New" },
});

it.effect("copies days and times, in winter and in summer, and reads them in its own results", () =>
  Effect.gen(function* () {
    vi.stubEnv("TZ", "America/New_York");
    const columns = [
      { name: "due", type: "date" as const, required: false },
      { name: "arrival", type: "datetime" as const, required: false },
      textColumn("note"),
    ];
    yield* createEntity({ name: "order", columns });
    yield* createEntity({ name: "delivery", columns });
    const copy = { due: "{{trigger.row.due}}", arrival: "{{trigger.row.arrival}}" };
    const note = "{{steps.add.row.due}} at {{steps.add.row.arrival}}";
    const { id } = yield* createAutomation(userId, {
      name: "On order",
      modelChoice: { provider: "claude", model: null },
      enabled: true,
      definition: {
        version: 1,
        trigger: { type: "row.created", entity: "order" },
        steps: [
          { key: "add", type: "insert_row", entity: "delivery", values: copy },
          {
            key: "tell",
            type: "update_row",
            entity: "delivery",
            rowId: "{{steps.add.row.id}}",
            values: { arrival: "{{steps.add.row.arrival}}", note },
          },
        ],
      },
    });
    const orders = yield* insertRows("order", [
      { due: "2026-12-30", arrival: Date.parse("2026-12-31T04:59Z") },
      { due: "2026-07-01", arrival: Date.parse("2026-07-01T04:00Z") },
    ]).pipe(Effect.provideService(RowSource, { type: "api", userId }));
    const runs = yield* query((db) =>
      db
        .select({ eventId: automationRuns.eventId })
        .from(automationRuns)
        .orderBy(asc(automationRuns.id)),
    );

    for (const { eventId } of runs) {
      yield* handleRun({ automationId: id, eventId }).execute;
    }

    expect(yield* listRows("delivery")).toStrictEqual([
      { ...orders[0], note: "2026-12-30 at 2026-12-30T23:59:00-05:00" },
      { ...orders[1], note: "2026-07-01 at 2026-07-01T00:00:00-04:00" },
    ]);
  }).pipe(Effect.provide(testServices)),
);

it.effect("fills in templates inside a longer text", () =>
  Effect.gen(function* () {
    const values = {
      title: "Parcel {{trigger.row.code}} from {{ trigger.row.sender }}",
      code: "{{trigger.row.code}}-{{trigger.rowId}}",
    };
    const step: AutomationStep = { key: "add", type: "insert_row", entity: "parcel", values };
    const [execute] = yield* runsForMails(step, [{ code: "1Z", sender: "Shop" }]);
    assert(execute);

    yield* execute;

    expect(yield* listRows("parcel")).toMatchObject([
      { title: "Parcel 1Z from Shop", code: "1Z-1" },
    ]);
  }).pipe(Effect.provide(testServices)),
);

it.effect("saves braces in the data of the trigger as they are", () =>
  Effect.gen(function* () {
    const step: AutomationStep = {
      key: "save",
      type: "upsert_row",
      entity: "parcel",
      matchOn: { code: "{{trigger.row.code}}" },
      values: { title: "{{trigger.row.sender}}" },
    };
    const mail = { code: "Hi {{first_name}}, order", sender: "x {{trigger.row.code}}" };

    for (const execute of yield* runsForMails(step, [mail, mail])) {
      yield* execute;
    }

    expect(yield* listRows("parcel")).toStrictEqual([
      { id: 1, code: mail.code, sender: null, title: mail.sender },
    ]);
  }).pipe(Effect.provide(testServices)),
);

it.effect.each<[string, RowValues, RowValues]>([
  ["is not in the event", { code: "{{trigger.row.missing}}" }, { code: "1Z" }],
  ["is null", { code: "{{trigger.row.code}}" }, { code: null }],
  ["is missing in a longer text", { title: "Parcel {{trigger.row.code}}" }, { code: null }],
  ["was never given", {}, { code: "1Z" }],
])("does not upsert a row when the match value %s", ([, matchOn, mail]) =>
  Effect.gen(function* () {
    const existing = [
      { code: "2Z", title: "Mine" },
      { code: null, title: "Parcel " },
      { code: "", title: "Empty" },
    ];
    const before = yield* insertRows("parcel", existing);
    const [execute] = yield* runsForMails(upsertParcel(matchOn), [mail]);
    assert(execute);

    expect(yield* Effect.flip(execute)).toBeInstanceOf(NonRetryableJobError);

    expect(yield* listRows("parcel")).toStrictEqual(before);
  }).pipe(Effect.provide(testServices)),
);

it.effect("upserts one row for runs at the same time with the same match value", () =>
  Effect.gen(function* () {
    const step = upsertParcel({ code: "{{trigger.row.code}}" });
    const runs = yield* runsForMails(step, [{ code: "1Z" }, { code: "1Z" }]);

    yield* Effect.all(runs, { concurrency: "unbounded" });

    expect(yield* listRows("parcel")).toMatchObject([{ id: 1, code: "1Z" }]);
  }).pipe(Effect.provide(testServices)),
);

const PARCEL = { key: "save", entity: "parcel" } as const;

it.effect.each<[string, AutomationStep, RegExp]>([
  [
    "a value of the wrong type",
    { ...PARCEL, type: "insert_row", values: { due: "{{trigger.row.code}}" } },
    /"save" \(insert_row\) failed: Row 1: Column "due" must be a day that exists/,
  ],
  [
    "an unknown column",
    { ...PARCEL, type: "upsert_row", matchOn: { code: "1Z" }, values: { nothing: "x" } },
    /Unknown column "nothing"/,
  ],
  [
    "a row that does not exist",
    { ...PARCEL, type: "update_row", rowId: 9, values: { title: "x" } },
    /Row with id 9 not found/,
  ],
  [
    "a row id that is not a number",
    { ...PARCEL, type: "update_row", rowId: "{{trigger.row.code}}", values: { title: "x" } },
    /Invalid row id/,
  ],
])("does not try again to write %s", ([, step, message]) =>
  Effect.gen(function* () {
    yield* updateEntity({
      name: "parcel",
      addColumns: [{ name: "due", type: "date", required: false }],
      columnDescriptions: {},
    });
    const [execute] = yield* runsForMails(step, [{ code: "" }]);
    assert(execute);

    const error = yield* Effect.flip(execute);

    expect(error).toBeInstanceOf(NonRetryableJobError);
    expect(error.message).toMatch(message);
  }).pipe(Effect.provide(testServices)),
);

it.effect("tries again when the table does not exist yet", () =>
  Effect.gen(function* () {
    const step: AutomationStep = { key: "save", type: "insert_row", entity: "later", values: {} };
    const [execute] = yield* runsForMails(step, [{}]);
    assert(execute);

    expect(yield* Effect.flip(execute)).not.toBeInstanceOf(NonRetryableJobError);

    yield* createEntity({ name: "later", columns: [] });
    yield* execute;
    expect(yield* listRows("later")).toHaveLength(1);
  }).pipe(Effect.provide(testServices)),
);

it.effect("tries again when the database fails", () =>
  Effect.gen(function* () {
    const step: AutomationStep = { ...PARCEL, type: "insert_row", values: { title: "x" } };
    const [execute] = yield* runsForMails(step, [{}]);
    assert(execute);
    const nothing = Effect.succeed({ getStatements: () => [], topics: [] });
    subscribeToRowEvents("busy", () => Effect.die(new Error("database is locked")));

    const error = yield* Effect.flip(execute).pipe(
      Effect.ensuring(Effect.sync(() => subscribeToRowEvents("busy", () => nothing))),
    );

    expect(error).not.toBeInstanceOf(NonRetryableJobError);
    expect(error.message).toMatch(/database is locked/);
    yield* execute;
    expect(yield* listRows("parcel")).toHaveLength(1);
  }).pipe(Effect.provide(testServices)),
);
