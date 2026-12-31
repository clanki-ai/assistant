import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import type { TriggerEvent } from "@clanki/contracts/automations/types";
import { automationRuns } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createAutomation } from "@clanki/engine/automations";
import { runEffect, stopServices } from "#/lib/services.ts";

import { createAgentTools } from "./server.ts";

const modelChoice = { provider: "claude", model: null };
const longText = "x".repeat(5000);
const mail: TriggerEvent = {
  id: "event",
  type: "row.created",
  entity: "email",
  rowId: 7,
  row: { id: 7, body_html: longText },
  source: { type: "system" },
  occurredAt: "2026-12-01T08:00:00.000Z",
};

const database = setUpTestDatabase();
let userId: string;

beforeEach(async () => {
  userId = await createTestUser(database.db);
});
afterEach(() => stopServices());

const addAutomation = (name: string) =>
  runEffect(
    createAutomation(userId, {
      name,
      enabled: true,
      modelChoice,
      definition: {
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [{ key: "ring", type: "send_notification", message: "Hello" }],
      },
    }),
  );

async function addRun(
  automation: Awaited<ReturnType<typeof addAutomation>>,
  eventId: string,
  outcome: Pick<typeof automationRuns.$inferInsert, "status" | "error" | "stepResults">,
) {
  await database.db.insert(automationRuns).values({
    automationId: automation.id,
    eventId,
    definitionSnapshot: JSON.stringify(automation.definition),
    triggerSnapshot: JSON.stringify(mail),
    startedAt: new Date("2026-12-01T08:00:00Z"),
    finishedAt: new Date("2026-12-01T08:00:05Z"),
    ...outcome,
  });
}

async function listRuns(input: unknown) {
  const tools = await runEffect(
    createAgentTools({ id: "chat", userId }, modelChoice, { notes: null }),
  );
  const tool = tools.find(({ name }) => name === "list_automation_runs");
  if (!tool) {
    throw new Error("There is no list_automation_runs");
  }
  return runEffect(tool.execute(input, new AbortController().signal, "call-1"));
}

it("gives the newest runs first, of one automation or with one status", async () => {
  const sort = await addAutomation("Sort");
  const ring = await addAutomation("Ring");
  await addRun(sort, "a", { status: "success" });
  await addRun(ring, "b", { status: "failed", error: "No phone" });
  await addRun(sort, "c", { status: "failed", error: "No answer" });

  expect(await listRuns({})).toMatchObject([
    { automationName: "Sort", status: "failed", error: "No answer" },
    { automationName: "Ring", status: "failed", error: "No phone" },
    { automationName: "Sort", status: "success", error: null },
  ]);
  expect(await listRuns({ limit: 1 })).toMatchObject([{ error: "No answer" }]);
  expect(await listRuns({ automationId: sort.id, status: "success" })).toMatchObject([
    { automationId: sort.id, status: "success" },
  ]);
  await expect(listRuns({ automationId: 99 })).rejects.toThrow("Automation 99 not found");
});

it("names the row that started a run without its content, and shortens long results", async () => {
  await addRun(await addAutomation("Sort"), "a", {
    status: "success",
    stepResults: JSON.stringify({ save: { row: { id: 1, texts: [longText] }, created: true } }),
  });

  expect(await listRuns({})).toStrictEqual([
    {
      id: 1,
      automationId: 1,
      automationName: "Sort",
      status: "success",
      startedAt: new Date("2026-12-01T08:00:00Z"),
      finishedAt: new Date("2026-12-01T08:00:05Z"),
      trigger: { type: "row.created", entity: "email", rowId: 7 },
      error: null,
      stepResults: {
        save: {
          row: { id: 1, texts: [`${"x".repeat(300)}… [4700 more characters]`] },
          created: true,
        },
      },
    },
  ]);
});
