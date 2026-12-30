import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { assert, beforeEach, vi } from "vite-plus/test";

import type { AutomationDefinition } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { jobs } from "@clanki/db/schema";
import { dbLayer, query } from "@clanki/db/service";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";

import { createAutomation, requireAutomation, updateAutomation } from "./registry.ts";
import { recordAutomationRunFailure } from "./run.ts";
import { findLatestAutomationRun, listAutomationRuns } from "./runs.ts";
import { Automations } from "./service.ts";
import { automationsWith } from "../testing/automations.ts";
import { nothingConnected } from "../testing/connected-tools.ts";

vi.mock(import("@clanki/db/changes"), { spy: true });

const database = setUpTestDatabase();
const onError = vi.fn<ReportError>();
const services = Layer.merge(automationsWith({ onError }), nothingConnected).pipe(
  Layer.provideMerge(dbLayer),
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

/** Time passes in steps, because the scheduler can still be busy when the clock moves. */
const runsAt = Effect.fnUntraced(function* (id: number, time: string) {
  yield* TestClock.setTime(Date.parse(time));
  let next = (yield* requireAutomation(id, userId)).nextRunAt;
  while (next !== null && next.getTime() <= Date.parse(time)) {
    yield* TestClock.adjust("1 second");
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
