import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, assert, beforeEach, vi } from "vite-plus/test";

import type {
  AgentContextItem,
  AutomationDefinition,
  AutomationStep,
  ScheduleEvent,
} from "@clanki/contracts/automations/types";
import { EntityQueries } from "@clanki/db/entity-queries";
import { automationRuns } from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { createTestUser, runWithDb, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { automationsWith, handleRun } from "../testing/automations.ts";
import { nothingConnected } from "../testing/connected-tools.ts";
import type { StepServices } from "./executor.ts";
import { createAutomation, requireAutomation } from "./registry.ts";
import { automationRunStatements } from "./runs.ts";

const database = setUpTestDatabase();
const generate = vi.fn<StepServices["generate"]>(() => Effect.succeed({ done: true }));
// With the real time, because moving the clock of the test would else stop a query that runs.
const rowReader = Layer.effectContext(TestClock.withLive(Layer.build(EntityQueries.layer)));
const testServices = Layer.merge(automationsWith({ generate }), nothingConnected).pipe(
  Layer.provideMerge(rowReader),
  Layer.provideMerge(Db.layer),
);
let userId: string;

beforeEach(async () => {
  vi.stubEnv("TZ", "America/New_York");
  generate.mockClear();
  userId = await createTestUser(database.db);
  const columns = [
    { name: "arrived", type: "datetime" as const, required: false },
    { name: "due", type: "date" as const, required: false },
    { name: "is_read", type: "boolean" as const, required: false },
  ];
  await runWithDb(createEntity({ name: "message", columns }));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const create = (definition: AutomationDefinition) =>
  createAutomation(userId, {
    name: "On message",
    modelChoice: { provider: "claude", model: null },
    enabled: true,
    definition,
  });

const askStep = (context: AgentContextItem[]): AutomationStep => ({
  key: "ask",
  type: "run_agent",
  prompt: "Read it",
  context,
  outputSchema: { done: { type: "boolean" } },
});

/** Answers with what the AI got. */
const execute = Effect.fnUntraced(function* (run: Parameters<typeof handleRun>[0]) {
  yield* handleRun(run).execute;
  const asked = generate.mock.lastCall?.[0];
  assert(asked);
  const sections = asked.prompt.split("\n\n## ").slice(1);
  return {
    told: asked.systemPrompt.split("\n\n").at(-1),
    values: sections.map((section): unknown => JSON.parse(section.slice(section.indexOf("\n")))),
  };
});

it.effect("gives an AI step a row that it looks up as the rest of the automation sees it", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-30T05:10:20.300Z"));
    const { id } = yield* create({
      version: 1,
      trigger: { type: "row.created", entity: "message" },
      steps: [
        askStep([
          { source: "path", path: "trigger.row" },
          { source: "entity_row", entity: "message", rowId: "{{trigger.rowId}}" },
        ]),
      ],
    });
    yield* insertRows("message", [
      { arrived: Date.parse("2026-12-30T04:50Z"), due: "2026-12-31", is_read: false },
      { arrived: Date.parse("2026-07-01T04:10Z"), due: null, is_read: true },
    ]).pipe(Effect.provideService(RowSource, { type: "api", userId }));
    const [first, second] = yield* query((db) => db.select().from(automationRuns));
    assert(first && second);

    const winter = {
      id: 1,
      arrived: "2026-12-29T23:50:00-05:00",
      due: "2026-12-31",
      is_read: false,
    };
    const { told, values } = yield* execute({ automationId: id, eventId: first.eventId });
    expect(values).toStrictEqual([winter, winter]);
    expect(told).toBe("It is now 2026-12-30T00:10:20-05:00, in the time zone America/New_York.");

    const summer = { id: 2, arrived: "2026-07-01T00:10:00-04:00", due: null, is_read: true };
    const later = yield* execute({ automationId: id, eventId: second.eventId });
    expect(later.values).toStrictEqual([summer, summer]);
  }).pipe(Effect.provide(testServices)),
);

it.effect("tells an AI step on a schedule the time that it was scheduled for", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-30T14:00Z"));
    const { id } = yield* create({
      version: 1,
      trigger: { type: "schedule", cron: "0 22 * * *", timeZone: "America/New_York" },
      steps: [askStep([])],
    });
    const event: ScheduleEvent = {
      id: "schedule",
      type: "schedule",
      scheduledAt: "2026-12-30T03:00:00.000Z",
      previousAt: null,
    };
    const automation = yield* requireAutomation(id, userId);
    yield* query((db) => db.batch(automationRunStatements(db, automation, event)));

    const { told } = yield* execute({ automationId: id, eventId: event.id });

    expect(told).toBe(
      "It is now 2026-12-30T09:00:00-05:00, in the time zone America/New_York. This run was scheduled for 2026-12-29T22:00:00-05:00.",
    );
  }).pipe(Effect.provide(testServices)),
);
