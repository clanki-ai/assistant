import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { afterEach, vi } from "vite-plus/test";

import {
  data,
  fakeServer,
  lateAnswer,
  open,
  refusal,
  services,
  settle,
} from "../testing/server.ts";
import {
  automationRunsQuery,
  automationsQuery,
  deleteAutomation,
  loadOlderAutomationRuns,
  updateAutomation,
} from "./automations.ts";

const automation = {
  id: 5,
  userId: "owner",
  name: "Welcome a customer",
  description: null,
  enabled: true,
  definition: {
    version: 1,
    trigger: { type: "row.created", entity: "customer" },
    steps: [{ key: "notify", type: "webhook", url: "https://example.com/hook", method: "POST" }],
  },
  modelChoice: { provider: "claude", model: null },
  nextRunAt: null,
  createdAt: "2026-01-01T09:00:00.000Z",
  updatedAt: "2026-01-01T09:00:00.000Z",
};

const runs = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: from - index,
    status: "success",
    trigger: { type: "row.created", entity: "customer", rowId: 1 },
    error: null,
    startedAt: null,
    finishedAt: null,
  }));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("disables an automation at once, and enables it again when the server refuses", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const late = lateAnswer();
    server.answer("GET /api/automations", data([automation]));
    server.answer("PATCH /api/automations/5", late.answer);
    const automations = yield* open(automationsQuery());
    const write = yield* Effect.forkChild(
      Effect.flip(updateAutomation({ id: 5, input: { enabled: false } })),
    );
    yield* settle;
    expect(automations.read()).toMatchObject({ data: [{ enabled: false }] });
    late.resolve(refusal("broken", 500)());
    expect(yield* Fiber.join(write)).toMatchObject({ code: "broken" });
    expect(automations.read()).toMatchObject({ data: [{ enabled: true }], error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("keeps a deleted automation on the list until the server agrees", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const late = lateAnswer();
    server.answer("GET /api/automations", data([automation]));
    server.answer("DELETE /api/automations/5", late.answer);
    const automations = yield* open(automationsQuery());
    server.answer("GET /api/automations", lateAnswer().answer);
    yield* Effect.forkChild(deleteAutomation(5));
    yield* settle;
    expect(automations.read().data).toHaveLength(1);
    late.resolve(data({ deleted: true })());
    yield* settle;
    expect(automations.read().data).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("does not take a page of runs that failed to load for the end of the list", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/automations/5/runs?limit=50", data(runs(60, 50)));
    server.answer("GET /api/automations/5/runs?limit=50&beforeId=11", refusal("broken", 500));
    const list = yield* open(automationRunsQuery(5));

    expect(yield* Effect.flip(loadOlderAutomationRuns(5))).toMatchObject({ code: "broken" });
    expect(list.read().data).toStrictEqual({ rows: runs(60, 50), hasMore: true });

    server.answer("GET /api/automations/5/runs?limit=50&beforeId=11", data(runs(10, 10)));
    yield* loadOlderAutomationRuns(5);
    expect(list.read().data).toStrictEqual({ rows: runs(60, 60), hasMore: false });
  }).pipe(Effect.provide(services)),
);
