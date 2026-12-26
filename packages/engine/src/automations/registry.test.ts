import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach } from "vite-plus/test";

import type { AutomationStep } from "@clanki/contracts/automations/types";
import { Db } from "@clanki/db/service";
import { createTestUser, openTestDatabase } from "@clanki/db/testing";

import { createAutomation, updateAutomation } from "./registry.ts";

const step: AutomationStep = {
  key: "notify",
  type: "webhook",
  method: "POST",
  url: "http://127.0.0.1:1/",
};
const trigger = { type: "row.created" as const, entity: "order" };

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let userId: string;
let id: number;

beforeEach(async () => {
  database = await openTestDatabase();
  userId = await createTestUser(database.db);
  const definition = { version: 1 as const, trigger, steps: [step] };
  ({ id } = await Effect.runPromise(
    createAutomation(userId, { name: "On order", enabled: true, definition }).pipe(
      Effect.provide(Db.layer),
    ),
  ));
});
afterEach(() => database.dispose());

const refusedUpdate = (automationId: number) =>
  updateAutomation(automationId, userId, {
    definition: { version: 1, trigger, steps: [step, step] },
  }).pipe(
    Effect.as("updated"),
    Effect.catchTag("AutomationNotFound", () => Effect.succeed("missing")),
    Effect.catchTag("InvalidAutomation", ({ message, status }) =>
      Effect.succeed(`${status}: ${message}`),
    ),
  );

it.effect("tells a missing automation apart from a definition that is refused", () =>
  Effect.gen(function* () {
    expect(yield* refusedUpdate(id + 1)).toBe("missing");
    expect(yield* refusedUpdate(id)).toBe('400: Duplicate step key "notify"');
  }).pipe(Effect.provide(Db.layer)),
);
