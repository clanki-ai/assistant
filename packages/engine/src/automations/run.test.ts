import { once } from "node:events";
import { createServer } from "node:http";

import * as Effect from "effect/Effect";
import { assert, afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  AI_NOT_CONFIGURED,
  AiPermanentError,
  AppError,
  type ReportError,
} from "@clanki/contracts/errors";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";
import { NonRetryableJobError } from "../jobs/index.ts";
import { createTestUser, openTestDatabase, runWithDb } from "@clanki/db/testing";

import { subscribeAutomationsToRowEvents } from "./dispatch.ts";
import { createAutomation } from "./registry.ts";
import type { GenerateStructured } from "./executor.ts";
import { executeAutomationRun, recordAutomationRunFailure } from "./run.ts";
import { listAutomationRuns } from "./runs.ts";
import type { AutomationStep } from "@clanki/contracts/automations/types";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let userId: string;
let hits: string[];
let failSecond: boolean;
let webhookOrigin: string;

const generate = vi.fn<GenerateStructured>();

const webhooks = createServer((request, response) => {
  hits.push(request.url ?? "");
  response.statusCode = request.url === "/second" && failSecond ? 500 : 200;
  response.end("{}");
});

beforeEach(async () => {
  hits = [];
  failSecond = false;
  database = await openTestDatabase();
  userId = await createTestUser(database.db);
  subscribeAutomationsToRowEvents(vi.fn<ReportError>());
  await runWithDb(createEntity({ name: "order", columns: [] }));
  webhooks.listen(0, "127.0.0.1");
  await once(webhooks, "listening");
  const address = webhooks.address();
  webhookOrigin = typeof address === "object" ? `http://127.0.0.1:${address?.port}` : "";
});
afterEach(async () => {
  webhooks.close();
  await once(webhooks, "close");
  database.dispose();
});

/** Creates an automation, triggers it with a new row, and returns the job of its run. */
async function triggerRun(steps: AutomationStep[]) {
  const automation = await createAutomation(userId, {
    name: "On order",
    enabled: true,
    definition: { version: 1, trigger: { type: "row.created", entity: "order" }, steps },
  });
  await runWithDb(
    insertRows("order", [{}]).pipe(Effect.provideService(RowSource, { type: "api", userId })),
  );
  const [run] = await listAutomationRuns(automation.id);
  assert(run);
  const loadRun = async () => (await listAutomationRuns(automation.id))[0];
  return { job: { automationId: automation.id, eventId: run.eventId }, loadRun };
}

function webhookStep(key: string): AutomationStep {
  return { key, type: "webhook", method: "POST", url: `${webhookOrigin}/${key}` };
}

const context = () => ({
  signal: new AbortController().signal,
  checkpoint: vi.fn<() => Promise<void>>(async () => {}),
});

describe("executeAutomationRun", () => {
  it("continues after the last finished step when a run is retried", async () => {
    const { job, loadRun } = await triggerRun([webhookStep("first"), webhookStep("second")]);

    failSecond = true;
    await expect(executeAutomationRun(job, context(), generate, runWithDb)).rejects.toThrow(
      /"second".*status 500/,
    );
    expect(await loadRun()).toMatchObject({ status: "running", stepResults: { first: {} } });

    failSecond = false;
    await executeAutomationRun(job, context(), generate, runWithDb);
    await executeAutomationRun(job, context(), generate, runWithDb);

    expect(hits).toStrictEqual(["/first", "/second", "/second"]);
    expect(await loadRun()).toMatchObject({ status: "success", error: null });
  });

  it("records why a run failed", async () => {
    const { job, loadRun } = await triggerRun([webhookStep("first")]);

    await recordAutomationRunFailure(job, new Error("gave up"));

    expect(await loadRun()).toMatchObject({ status: "failed", error: "gave up" });
  });

  const askStep: AutomationStep = {
    key: "ask",
    type: "run_agent",
    prompt: "Label it",
    context: [{ source: "path", path: "trigger.rowId" }],
    outputSchema: { label: { type: "string" } },
  };

  it("saves the answer of an AI step when it has the requested shape", async () => {
    const { job, loadRun } = await triggerRun([askStep]);

    generate.mockResolvedValueOnce({ label: 7 });
    await expect(executeAutomationRun(job, context(), generate, runWithDb)).rejects.toThrow(
      /"ask"/,
    );

    generate.mockResolvedValueOnce({ label: "bill" });
    await executeAutomationRun(job, context(), generate, runWithDb);

    expect(await loadRun()).toMatchObject({ stepResults: { ask: { label: "bill" } } });
    expect(generate.mock.lastCall?.[0].schema).toMatchObject({ required: ["label"] });
  });

  it.each<[string, Error]>([
    ["no provider is configured", new AppError("No provider", AI_NOT_CONFIGURED, 503)],
    ["the user has to sign in", new AiPermanentError("Not signed in")],
  ])("does not retry an AI step when %s", async (_, error) => {
    const { job } = await triggerRun([askStep]);
    generate.mockRejectedValueOnce(error);

    const failure = executeAutomationRun(job, context(), generate, runWithDb);

    await expect(failure).rejects.toBeInstanceOf(NonRetryableJobError);
    await expect(failure).rejects.toThrow(error.message);
  });
});
