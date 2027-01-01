import { once } from "node:events";
import { createServer } from "node:http";

import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { assert, afterEach, beforeEach, describe, vi } from "vite-plus/test";

import { AiPermanentError, isAppError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { jobs } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { createEntity } from "@clanki/ontology/entities";
import { subscribeToRowEvents } from "@clanki/ontology/events";
import { insertRows, listRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";
import {
  createTestUser,
  setUpTestDatabase,
  runWithDb,
  testServices as databaseServices,
} from "@clanki/db/testing";

import { NonRetryableJobError } from "../jobs/index.ts";
import { createAutomation } from "./registry.ts";
import type { StepServices } from "./executor.ts";
import { findLatestAutomationRun, listAutomationRuns, searchAutomationRuns } from "./runs.ts";
import { automationsWith, handleRun } from "../testing/automations.ts";
import { nothingConnected } from "../testing/connected-tools.ts";
import type { AutomationStep } from "@clanki/contracts/automations/types";

vi.mock(import("@clanki/db/changes"), { spy: true });

const NOTHING = { getStatements: () => [], topics: [] };
const database = setUpTestDatabase();
let userId: string;
let hits: string[];
let failSecond: boolean;
let webhookOrigin: string;

const generate = vi.fn<StepServices["generate"]>();
const sendNotification = vi.fn<StepServices["sendNotification"]>(() => Effect.succeed(2));
const testServices = Layer.merge(
  automationsWith({ generate, sendNotification }),
  nothingConnected,
).pipe(Layer.provideMerge(databaseServices));

const webhooks = createServer((request, response) => {
  hits.push(request.url ?? "");
  if (request.url === "/silent") {
    return;
  }
  if (request.url === "/endless") {
    response.writeHead(500).write("part of a body");
    return;
  }
  response.statusCode = request.url === "/second" && failSecond ? 500 : 200;
  response.end("{}");
});

beforeEach(async () => {
  hits = [];
  failSecond = false;
  userId = await createTestUser(database.db);
  await runWithDb(createEntity({ name: "order", columns: [] }));
  await runWithDb(createEntity({ name: "copy", columns: [] }));
  webhooks.listen(0, "127.0.0.1");
  await once(webhooks, "listening");
  const address = webhooks.address();
  webhookOrigin = typeof address === "object" ? `http://127.0.0.1:${address?.port}` : "";
});
afterEach(async () => {
  webhooks.close();
  webhooks.closeAllConnections();
  await once(webhooks, "close");
});

const triggerRun = Effect.fnUntraced(function* (steps: AutomationStep[]) {
  const automation = yield* createAutomation(userId, {
    name: "On order",
    modelChoice: { provider: "claude", model: null },
    enabled: true,
    definition: { version: 1, trigger: { type: "row.created", entity: "order" }, steps },
  });
  yield* insertRows("order", [{}]).pipe(Effect.provideService(RowSource, { type: "api", userId }));
  const loadRun = findLatestAutomationRun(automation.id);
  const run = yield* loadRun;
  assert(run);
  return {
    topic: topics.automationRuns(automation.id),
    ...handleRun(run),
    loadRun,
    loadListed: Effect.map(listAutomationRuns(automation.id, { limit: 1 }), ([listed]) => listed),
  };
});

function webhookStep(key: string): AutomationStep {
  return { key, type: "webhook", method: "POST", url: `${webhookOrigin}/${key}` };
}

const lookIn = (tables: string[]): AutomationStep => ({
  key: "look",
  type: "run_agent",
  prompt: "Is it new?",
  context: [],
  tables,
  outputSchema: { type: "object", properties: { is_new: { type: "boolean" } } },
});

describe("executeAutomationRun", () => {
  it.effect("continues after the last finished step when a run is retried", () =>
    Effect.gen(function* () {
      const { execute, loadRun } = yield* triggerRun([webhookStep("first"), webhookStep("second")]);

      failSecond = true;
      const error = yield* Effect.flip(execute);
      expect(error.message).toMatch(/"second".*status 500/);
      expect(isAppError(error)).toBe(false);
      expect(yield* loadRun).toMatchObject({ status: "running", stepResults: { first: {} } });

      failSecond = false;
      yield* execute;
      yield* execute;

      expect(hits).toStrictEqual(["/first", "/second", "/second"]);
      expect(yield* loadRun).toMatchObject({ status: "success", error: null });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("lets the AI look only in the tables of its step, one run after another", () =>
    Effect.gen(function* () {
      expect((yield* Effect.flip(triggerRun([lookIn(["copy", "nothing"])]))).message).toBe(
        'Table "nothing" not found',
      );
      generate.mockReturnValueOnce(Effect.succeed({ is_new: true }));

      const { execute } = yield* triggerRun([lookIn(["copy"])]);
      yield* execute;

      expect(generate).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tables: ["copy"] }),
      );
      const saved = yield* query((db) => db.select({ queue: jobs.queue }).from(jobs));
      expect(saved).toHaveLength(1);
      expect(saved[0]?.queue).toMatch(/^automation-run:\d+$/);
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("does only the steps that are for the day of the event", () =>
    Effect.gen(function* () {
      const when = { path: "trigger.occurredAt", op: "eq" as const };
      const { execute, loadRun } = yield* triggerRun([
        { ...webhookStep("now"), when: { ...when, value: "{{today}}" } },
        { ...webhookStep("later"), when: { ...when, value: "{{today+1}}" } },
      ]);

      yield* execute;

      expect(hits).toStrictEqual(["/now"]);
      expect((yield* loadRun)?.stepResults).toMatchObject({ later: { skipped: true } });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("tells open apps when a run is saved, starts and ends, and not of its steps", () =>
    Effect.gen(function* () {
      vi.mocked(announce).mockClear();
      const steps = [webhookStep("first"), webhookStep("second")];
      const { execute, topic } = yield* triggerRun(steps);
      const countChanges = () =>
        vi.mocked(announce).mock.calls.filter(([changed]) => changed.includes(topic)).length;
      expect(countChanges()).toBe(1);

      failSecond = true;
      yield* Effect.flip(execute);
      expect(countChanges()).toBe(2);
      failSecond = false;
      yield* execute;
      expect(countChanges()).toBe(3);
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("records why a run failed", () =>
    Effect.gen(function* () {
      const { recordFailure, loadListed } = yield* triggerRun([webhookStep("first")]);

      yield* recordFailure(new Error("gave up"));

      expect(yield* loadListed).toMatchObject({
        status: "failed",
        error: "Something went wrong in Clanki. Ask in a chat why this run failed.",
      });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("tells the user in plain words why a run failed, and the assistant all of it", () =>
    Effect.gen(function* () {
      const { execute, recordFailure, loadListed } = yield* triggerRun([
        webhookStep("first"),
        webhookStep("second"),
      ]);
      failSecond = true;

      yield* recordFailure(yield* Effect.flip(execute));

      const { host } = new URL(webhookOrigin);
      expect(yield* loadListed).toMatchObject({
        error: `Step 2 failed: ${host} did not accept the data.`,
      });
      const [run] = yield* searchAutomationRuns(userId, { limit: 1 });
      expect(run?.error).toBe(
        'automation step "second" (webhook) failed: Webhook failed with status 500',
      );
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("gives up on a webhook that does not answer", () =>
    Effect.gen(function* () {
      const { execute } = yield* triggerRun([webhookStep("silent")]);
      const asked = once(webhooks, "request");
      const running = yield* Effect.forkChild(Effect.flip(execute));
      yield* Effect.promise(() => asked);

      yield* TestClock.adjust("10 minutes");

      expect((yield* Fiber.join(running)).message).toMatch(/did not answer/);
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("does not wait for the body of an error", () =>
    Effect.gen(function* () {
      const { execute } = yield* triggerRun([webhookStep("endless")]);

      expect((yield* Effect.flip(execute)).message).toMatch(/status 500/);
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("saves the result of a row that it was writing when it is interrupted", () =>
    Effect.gen(function* () {
      const steps: AutomationStep[] = [
        { key: "copy", type: "insert_row", entity: "copy", values: {} },
        webhookStep("next"),
      ];
      const { execute, loadRun } = yield* triggerRun(steps);
      const writing = Promise.withResolvers<undefined>();
      subscribeToRowEvents("writing", () => {
        writing.resolve(undefined);
        return Effect.succeed(NOTHING);
      });
      const running = yield* Effect.forkChild(execute);
      yield* Effect.promise(() => writing.promise);

      yield* Fiber.interrupt(running);
      expect(yield* loadRun).toMatchObject({ stepResults: { copy: { created: true } } });
      expect(hits).toStrictEqual([]);

      yield* execute;
      expect(yield* listRows("copy")).toHaveLength(1);
      expect(hits).toStrictEqual(["/next"]);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => subscribeToRowEvents("writing", () => Effect.succeed(NOTHING))),
      ),
      Effect.provide(testServices),
    ),
  );

  it.effect("sends a notification with the values of the row", () =>
    Effect.gen(function* () {
      const { execute, loadRun } = yield* triggerRun([
        {
          key: "tell",
          type: "send_notification",
          title: "New {{trigger.entity}}",
          message: "Number {{trigger.rowId}} came in",
        },
      ]);

      yield* execute;

      expect(sendNotification.mock.lastCall?.[0]).toMatchObject({
        title: "New order",
        message: "Number 1 came in",
      });
      expect(yield* loadRun).toMatchObject({ stepResults: { tell: { phones: 2 } } });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("fails when a notification turns out to have no text", () =>
    Effect.gen(function* () {
      const { execute } = yield* triggerRun([
        { key: "tell", type: "send_notification", message: "{{trigger.row.nothing}}" },
      ]);

      expect((yield* Effect.flip(execute)).message).toMatch(/no text/);
    }).pipe(Effect.provide(testServices)),
  );

  const askStep: AutomationStep = {
    key: "ask",
    type: "run_agent",
    prompt: "Label it",
    context: [{ source: "path", path: "trigger.rowId" }],
    outputSchema: { label: { type: "string" } },
  };

  it.effect("saves the answer of an AI step when it has the requested shape", () =>
    Effect.gen(function* () {
      const sender = { type: "object", properties: { name: { type: "string" } } };
      const outputSchema = { label: { type: "string" }, senders: { type: "array", items: sender } };
      const { execute, loadRun } = yield* triggerRun([{ ...askStep, outputSchema }]);

      const senders = [{ name: "Acme" }];
      generate.mockReturnValueOnce(Effect.succeed({ label: 7, senders }));
      expect((yield* Effect.flip(execute)).message).toMatch(/"ask".*output\.label must be string/);

      const extra = [{ name: "Acme", phone: "1" }];
      generate.mockReturnValueOnce(Effect.succeed({ label: "bill", senders: extra }));
      expect((yield* Effect.flip(execute)).message).toMatch(/output\.senders\.0\.phone does not/);

      generate.mockReturnValueOnce(Effect.succeed({ label: "bill", senders }));
      yield* execute;

      expect(yield* loadRun).toMatchObject({ stepResults: { ask: { label: "bill", senders } } });
      expect(generate.mock.lastCall?.[0].modelChoice).toStrictEqual({
        provider: "claude",
        model: null,
      });
      expect(generate.mock.lastCall?.[0].schema).toStrictEqual({
        type: "object",
        properties: {
          label: { type: "string" },
          senders: {
            type: "array",
            items: { ...sender, required: ["name"], additionalProperties: false },
          },
        },
        required: ["label", "senders"],
        additionalProperties: false,
      });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("asks the AI for output fields that are named as a JSON Schema keyword", () =>
    Effect.gen(function* () {
      const outputSchema = { type: { type: "string" }, required: { type: "boolean" } };
      const { execute, loadRun } = yield* triggerRun([{ ...askStep, outputSchema }]);
      const ask = { type: "bill", required: true };
      generate.mockReturnValueOnce(Effect.succeed(ask));

      yield* execute;

      expect(generate.mock.lastCall?.[0].schema).toMatchObject({
        properties: outputSchema,
        required: ["type", "required"],
      });
      expect(yield* loadRun).toMatchObject({ stepResults: { ask } });
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("waits until the AI has stopped when it is interrupted", () =>
    Effect.gen(function* () {
      const { execute } = yield* triggerRun([askStep]);
      const asked = yield* Deferred.make<true>();
      const hasStopped = vi.fn<() => void>();
      const stop = Effect.promise(() => runWithDb(listRows("order"))).pipe(
        Effect.tap(() => Effect.sync(hasStopped)),
      );
      generate.mockReturnValueOnce(
        Deferred.succeed(asked, true).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() => stop),
        ),
      );
      const running = yield* Effect.forkChild(execute);
      yield* Deferred.await(asked);

      yield* Fiber.interrupt(running);

      expect(hasStopped).toHaveBeenCalledOnce();
    }).pipe(Effect.provide(testServices)),
  );

  it.effect("does not retry an AI step when the user has to do something first", () =>
    Effect.gen(function* () {
      const { execute } = yield* triggerRun([askStep]);
      generate.mockReturnValueOnce(Effect.die(new AiPermanentError("Not signed in")));

      const error = yield* Effect.flip(execute);

      expect(error).toBeInstanceOf(NonRetryableJobError);
      expect(error.message).toContain("Not signed in");
    }).pipe(Effect.provide(testServices)),
  );
});
