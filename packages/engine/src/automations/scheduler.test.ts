import { setImmediate as nextTurn } from "node:timers/promises";

import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Pool from "effect/Pool";
import * as TestClock from "effect/testing/TestClock";
import { assert, beforeEach, vi } from "vite-plus/test";

import type { AutomationDefinition } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { EntityQueries } from "@clanki/db/entity-queries";
import { automations, jobs } from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { changeColumnType } from "@clanki/ontology/column-type";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows, listRows, updateRow } from "@clanki/ontology/rows";

import {
  createAutomation,
  listAutomationsWithColumn,
  requireAutomation,
  updateAutomation,
} from "./registry.ts";
import { recordAutomationRunFailure } from "./run.ts";
import {
  findLatestAutomationRun,
  findLatestScheduledRunOfRow,
  listAutomationRuns,
} from "./runs.ts";
import { Automations } from "./service.ts";
import { automationsWith, handleRun } from "../testing/automations.ts";
import { nothingConnected } from "../testing/connected-tools.ts";

vi.mock(import("@clanki/db/changes"), { spy: true });

const database = setUpTestDatabase();
const onError = vi.fn<ReportError>();
// With the real time, because its cleanup every minute would else run for all the years that a test skips.
const rowReader = Layer.effectContext(TestClock.withLive(Layer.build(EntityQueries.layer)));
const services = Layer.merge(automationsWith({ onError }), nothingConnected).pipe(
  Layer.provideMerge(rowReader),
  Layer.provideMerge(Db.layer),
);
let userId: string;

beforeEach(async () => {
  onError.mockClear();
  userId = await createTestUser(database.db);
});

const schedule = (cron = "0 8 * * *", timeZone = "Europe/Amsterdam"): AutomationDefinition => ({
  version: 1,
  trigger: { type: "schedule", cron, timeZone },
  steps: [{ key: "notify", type: "webhook", method: "POST", url: "http://127.0.0.1:1/" }],
});

const create = (definition = schedule()) =>
  createAutomation(userId, {
    name: "Digest",
    enabled: true,
    definition,
    modelChoice: { provider: "claude", model: null },
  });

/**
 * Time passes in small steps, because the scheduler can still be busy when the clock moves. It stands
 * still while the scheduler reads rows: that takes real time, and must not reach the limit of a query.
 */
const runsAt = Effect.fnUntraced(function* (id: number, time: string) {
  const { processes } = yield* EntityQueries;
  yield* TestClock.setTime(Date.parse(time));
  let next = (yield* requireAutomation(id, userId)).nextRunAt;
  while (next !== null && next.getTime() <= Date.parse(time)) {
    if ((yield* Pool.stats(processes)).used === 0) {
      yield* TestClock.adjust("20 millis");
    }
    // The answer with the rows only arrives between two turns of the event loop.
    yield* Effect.promise(() => nextTurn());
    next = (yield* requireAutomation(id, userId)).nextRunAt;
  }
  const runs = yield* listAutomationRuns(id, { limit: 10 });
  const latest = (yield* findLatestAutomationRun(id))?.triggerSnapshot;
  return { next: next?.toISOString(), runs, latest };
});

const startSchedules = Automations.use(({ start }) => start);

// The clock of the test is far ahead of the time at which the automation is made.
it.effect("runs once for all the times it missed", () =>
  Effect.gen(function* () {
    const { id } = yield* create();
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;

    const { next, runs, latest } = yield* runsAt(id, "2100-01-05T12:00:01Z");
    expect(next).toBe("2100-01-06T07:00:00.000Z");
    expect(runs).toHaveLength(1);
    expect(latest).toMatchObject({ scheduledAt: "2100-01-05T07:00:00.000Z", previousAt: null });
    expect(yield* query((db) => db.$count(jobs))).toBe(1);
    expect(onError).not.toHaveBeenCalled();
  }).pipe(Effect.provide(services)),
);

it.effect("skips a run while the previous one has not finished", () =>
  Effect.gen(function* () {
    const { id } = yield* create(schedule("* * * * *"));
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;
    yield* runsAt(id, "2100-01-05T12:00:01Z");
    const first = yield* findLatestAutomationRun(id);
    assert(first);

    const busy = yield* runsAt(id, "2100-01-05T12:01:01Z");
    expect(busy.next).toBe("2100-01-05T12:02:00.000Z");
    expect(busy.runs).toHaveLength(1);
    // The time of the next run is on the list of automations.
    expect(vi.mocked(announce).mock.calls.slice(-2)).toStrictEqual([
      [[topics.automations, topics.automationRuns(id)]],
      [[topics.automations]],
    ]);

    yield* recordAutomationRunFailure(first, new Error("Gave up"));
    const { runs, latest } = yield* runsAt(id, "2100-01-05T12:02:01Z");
    expect(runs).toHaveLength(2);
    expect(latest).toMatchObject({
      scheduledAt: "2100-01-05T12:02:00.000Z",
      previousAt: "2100-01-05T12:00:00.000Z",
    });
  }).pipe(Effect.provide(services)),
);

it.effect("has a next run only while it is enabled, counted from now", () =>
  Effect.gen(function* () {
    const { id, nextRunAt } = yield* create();
    expect(nextRunAt).toBeInstanceOf(Date);

    expect(yield* updateAutomation(id, userId, { enabled: false })).toMatchObject({
      nextRunAt: null,
    });
    expect(yield* updateAutomation(id, userId, { name: "Renamed" })).toMatchObject({
      nextRunAt: null,
    });
    expect(yield* updateAutomation(id, userId, { enabled: true })).toMatchObject({ nextRunAt });
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  [schedule("* * * * * *"), /must have 5 fields/],
  [schedule("0 25 * * *"), /Invalid cron expression/],
  [schedule("0 0 30 2 *"), /never happens/],
  [schedule("0 8 * * *", "Mars/Olympus"), /Unknown time zone/],
] as const)("refuses a schedule that cannot run", ([definition, message]) =>
  Effect.gen(function* () {
    expect((yield* Effect.flip(create(definition))).message).toMatch(message);
  }).pipe(Effect.provide(services)),
);

const PARCEL_COLUMNS = [
  { name: "code", type: "text" as const, required: false },
  { name: "expected_day", type: "date" as const, required: false },
  { name: "delivered", type: "boolean" as const, required: false },
  { name: "seen_at", type: "datetime" as const, required: false },
];

const eachOpenParcel: AutomationDefinition = {
  version: 1,
  trigger: { type: "schedule", cron: "* * * * *", timeZone: "Europe/Amsterdam" },
  forEach: {
    entity: "parcel",
    filter: { all: [{ field: "status", op: "neq", value: "delivered" }] },
  },
  steps: [
    {
      key: "check",
      type: "update_row",
      entity: "parcel",
      rowId: "{{each.rowId}}",
      values: { note: "{{each.row.code}} at {{trigger.scheduledAt}}" },
    },
  ],
};

const toText = (name: string) => ({ name, type: "text" as const, required: false });

const addParcels = Effect.gen(function* () {
  yield* createEntity({ name: "parcel", columns: ["code", "status", "note"].map(toText) });
  yield* insertRows("parcel", [
    { code: "A", status: "sent" },
    { code: "B", status: "delivered" },
    { code: "C", status: null },
  ]);
  // Starts the process that reads rows, which takes longer than the clock of the test waits.
  yield* listRows("parcel");
});

const execute = (automationId: number, eventId: string) =>
  handleRun({ automationId, eventId }).execute;

it.effect("runs once for each row that matches the filter, with that row", () =>
  Effect.gen(function* () {
    yield* addParcels;
    const { id } = yield* create(eachOpenParcel);
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;

    const { runs, latest } = yield* runsAt(id, "2100-01-05T12:00:01Z");
    const scheduledAt = "2100-01-05T12:00:00.000Z";
    const forRow = (rowId: number) => ({
      type: "schedule",
      scheduledAt,
      each: { entity: "parcel", rowId },
    });
    expect(runs.map((run) => run.trigger)).toStrictEqual([forRow(1), forRow(3)]);
    expect(latest).toMatchObject({ previousAt: null, each: { row: { id: 1, code: "A" } } });

    yield* execute(id, `schedule:parcel:1:${scheduledAt}`);
    expect(yield* listRows("parcel", { filters: { id: 1 } })).toMatchObject([
      { note: `A at ${scheduledAt}` },
    ]);
    expect(onError).not.toHaveBeenCalled();
  }).pipe(Effect.provide(services)),
);

it.effect("waits for the previous run of the same row only", () =>
  Effect.gen(function* () {
    yield* addParcels;
    const { id } = yield* create(eachOpenParcel);
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;
    yield* runsAt(id, "2100-01-05T12:00:01Z");
    yield* execute(id, "schedule:parcel:1:2100-01-05T12:00:00.000Z");
    yield* updateRow("parcel", 2, { status: "returned" });

    yield* runsAt(id, "2100-01-05T12:01:01Z");
    const find = (rowId: number) => findLatestScheduledRunOfRow(id, "parcel", rowId);
    expect((yield* find(1))?.triggerSnapshot).toMatchObject({
      scheduledAt: "2100-01-05T12:01:00.000Z",
      previousAt: "2100-01-05T12:00:00.000Z",
    });
    expect((yield* find(2))?.triggerSnapshot).toMatchObject({ previousAt: null });
    expect((yield* find(3))?.triggerSnapshot).toMatchObject({
      scheduledAt: "2100-01-05T12:00:00.000Z",
    });
  }).pipe(Effect.provide(services)),
);

it.effect("does not run a row twice for the same time", () =>
  Effect.gen(function* () {
    yield* addParcels;
    const { id } = yield* create(eachOpenParcel);
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;
    yield* runsAt(id, "2100-01-05T12:00:01Z");
    yield* execute(id, "schedule:parcel:1:2100-01-05T12:00:00.000Z");

    const nextRunAt = new Date("2100-01-05T12:00:00Z");
    yield* query((db) => db.update(automations).set({ nextRunAt }).where(eq(automations.id, id)));
    const { runs } = yield* runsAt(id, "2100-01-05T12:00:30Z");
    expect(runs).toHaveLength(2);
  }).pipe(Effect.provide(services)),
);

it.effect("knows yes from no in the rows that it runs for", () =>
  Effect.gen(function* () {
    const columns = [{ name: "delivered", type: "boolean" as const, required: false }];
    yield* createEntity({ name: "parcel", columns });
    yield* insertRows("parcel", [{ delivered: true }, { delivered: false }, { delivered: true }]);
    // Starts the process that reads rows, as above.
    yield* listRows("parcel");
    const filter = { all: [{ field: "delivered", op: "eq" as const, value: false }] };
    const forEach = { entity: "parcel", filter };
    const { id } = yield* create({ ...schedule("* * * * *"), forEach });
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;

    const { runs, latest } = yield* runsAt(id, "2100-01-05T12:00:01Z");
    expect(runs).toHaveLength(1);
    expect(latest).toMatchObject({ each: { rowId: 2, row: { id: 2, delivered: false } } });
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  ["Europe/Amsterdam", [1, 2, 3]],
  ["America/New_York", [1, 2]],
] as const)("runs for what is due today or earlier in %s", ([timeZone, expected]) =>
  Effect.gen(function* () {
    yield* createEntity({ name: "parcel", columns: PARCEL_COLUMNS });
    yield* insertRows("parcel", [
      { expected_day: "2100-01-04" },
      { expected_day: "2100-01-05" },
      { expected_day: "2100-01-06" },
      { expected_day: "2100-01-07" },
      { expected_day: "2100-01-04", delivered: true },
      {},
    ]);
    // Starts the process that reads rows, as above.
    yield* listRows("parcel");
    const all = [
      { field: "delivered", op: "neq" as const, value: true },
      { field: "expected_day", op: "lte" as const, value: "{{today}}" },
    ];
    const { id } = yield* create({
      ...schedule("* * * * *", timeZone),
      forEach: { entity: "parcel", filter: { all } },
    });
    // The 6th in Amsterdam, and still the 5th in New York.
    yield* TestClock.setTime(Date.parse("2100-01-05T23:30:00Z"));
    yield* startSchedules;

    const { runs } = yield* runsAt(id, "2100-01-05T23:30:01Z");
    const rowIds = runs.map(({ trigger }) => trigger.type === "schedule" && trigger.each?.rowId);
    expect(rowIds).toStrictEqual(expected);
  }).pipe(Effect.provide(services)),
);

it.effect("finds the rows by a column that was text, and names what uses it", () =>
  Effect.gen(function* () {
    yield* createEntity({ name: "parcel", columns: ["expected_day", "note"].map(toText) });
    yield* insertRows("parcel", [{ expected_day: "2100-01-05" }, { expected_day: "2100-01-06" }]);
    const each = (op: "eq" | "contains", field: string, value: string) => ({
      ...schedule("* * * * *"),
      forEach: { entity: "parcel", filter: { all: [{ field, op, value }] } },
    });
    const broken = yield* create(each("eq", "expected_day", "tomorrow"));
    const writes = yield* create({
      ...schedule(),
      steps: [
        { key: "add", type: "insert_row", entity: "parcel", values: { expected_day: "soon" } },
      ],
    });
    yield* create(each("contains", "note", "expected_days"));

    yield* changeColumnType({ entity: "parcel", column: "expected_day", from: "text", to: "date" });

    const using = yield* listAutomationsWithColumn(userId, "parcel", "expected_day");
    expect(using.map(({ id }) => id)).toStrictEqual([broken.id, writes.id]);
    expect(using[0]?.problem).toMatch(/"expected_day" has the type date, so compare it with/);
    expect(using[1]?.problem).toBeNull();
    // Starts the process that reads rows, as above.
    yield* listRows("parcel");
    const all = [{ field: "expected_day", op: "lte" as const, value: "{{today}}" }];
    const { id } = yield* create({
      ...schedule("* * * * *"),
      forEach: { entity: "parcel", filter: { all } },
    });
    yield* TestClock.setTime(Date.parse("2100-01-05T12:00:00Z"));
    yield* startSchedules;
    const { runs } = yield* runsAt(id, "2100-01-05T12:00:01Z");
    expect(runs).toMatchObject([{ trigger: { each: { rowId: 1 } } }]);
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  ["expected_day", "lte", "{{today+1h}}", /The only template here is {{today}}/],
  ["code", "eq", "{{trigger.scheduledAt}}", /The only template here is {{today}}/],
  ["code", "eq", "{{today}}", /"code" has the type text, and {{today}} only works on/],
  ["expected_day", "starts_with", "{{today}}", /cannot use starts_with with {{today}}/],
  ["expected_day", "eq", "2026-02-30", /has the type date, so compare it with a day/],
  ["expected_day", "gt", "2026-12-30T10:00Z", /has the type date, so compare it with a day/],
  ["expected_day", "lt", null, /has the type date, so compare it with a day/],
  ["seen_at", "gt", "yesterday", /has the type datetime, so compare it with a day.*milliseconds/],
] as const)("refuses the filter %s %s %s", ([field, op, value, message]) =>
  Effect.gen(function* () {
    yield* createEntity({ name: "parcel", columns: PARCEL_COLUMNS });
    const filter = { all: [{ field, op, value }] };
    const refused = create({ ...schedule(), forEach: { entity: "parcel", filter } });

    expect((yield* Effect.flip(refused)).message).toMatch(message);
  }).pipe(Effect.provide(services)),
);

it.effect("refuses a condition on a step with another template than a day", () =>
  Effect.gen(function* () {
    const when = { path: "trigger.scheduledAt", op: "eq" as const, value: "{{today+1h}}" };
    const steps = schedule().steps.map((step) => ({ ...step, when }));

    expect((yield* Effect.flip(create({ ...schedule(), steps }))).message).toMatch(
      /The only template here is {{today}}.*in the condition on step "notify"/,
    );
  }).pipe(Effect.provide(services)),
);

it.effect("refuses a filter on a column that the rows do not have", () =>
  Effect.gen(function* () {
    yield* addParcels;
    const filter = { all: [{ field: "state", op: "is_null" as const }] };
    const refused = create({ ...eachOpenParcel, forEach: { entity: "parcel", filter } });

    expect((yield* Effect.flip(refused)).message).toMatch(/Unknown column "state"/);
  }).pipe(Effect.provide(services)),
);
