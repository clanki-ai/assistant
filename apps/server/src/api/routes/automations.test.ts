import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createAutomation } from "@clanki/engine/automations/registry";
import type { AutomationDefinition, AutomationStep } from "@clanki/contracts/automations/types";
import { createTestUser, openTestDatabase } from "@clanki/db/testing";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { testSession } from "#/test/session.ts";

import { automationRoute } from "./automations/$id.ts";

vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(testSession),
}));

const notify: AutomationStep = {
  key: "notify",
  type: "webhook",
  method: "POST",
  url: "http://127.0.0.1:1/",
};
const definition: AutomationDefinition = {
  version: 1,
  trigger: { type: "row.created", entity: "order" },
  steps: [notify],
};

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let id: string;

beforeEach(async () => {
  database = await openTestDatabase();
  const userId = await createTestUser(database.db);
  const input = { name: "On order", enabled: true, definition };
  id = String((await runEffect(createAutomation(userId, input))).id);
});
afterEach(async () => {
  await stopServices();
  database.dispose();
});

const call = async (method: "GET" | "PATCH" | "DELETE", automationId: string, body?: unknown) => {
  const response = await callApi(automationRoute, method, { params: { id: automationId }, body });
  const answer: unknown = await response.json();
  return { status: response.status, body: answer };
};

it("changes only the fields it gets, and deletes", async () => {
  expect(await call("PATCH", id, { name: "Orders" })).toMatchObject({
    status: 200,
    body: { data: { name: "Orders", enabled: true, definition } },
  });
  expect(await call("DELETE", id)).toStrictEqual({
    status: 200,
    body: { data: { deleted: true } },
  });
  expect(await call("GET", id)).toStrictEqual({
    status: 404,
    body: { error: { code: "automation_not_found", message: `Automation ${id} not found` } },
  });
});

it.each([
  ["an id that is no number", "x", { name: "Orders" }, "Invalid automation id"],
  [
    "a definition that contradicts itself",
    undefined,
    { definition: { ...definition, steps: [notify, notify] } },
    'Duplicate step key "notify"',
  ],
])("refuses %s, and says why", async (_name, otherId, body, message) => {
  expect(await call("PATCH", otherId ?? id, body)).toStrictEqual({
    status: 400,
    body: { error: { code: "validation_error", message } },
  });
});

it("answers with an error that tells nothing when the database fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await database.db.run("ALTER TABLE automations RENAME TO gone");

  expect(await call("GET", id)).toStrictEqual({
    status: 500,
    body: { error: { code: "internal_error", message: "An unexpected error occurred" } },
  });
  expect(log).toHaveBeenCalledOnce();
});
