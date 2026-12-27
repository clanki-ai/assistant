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
import { automationsQuery, deleteAutomation, updateAutomation } from "./automations.ts";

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
