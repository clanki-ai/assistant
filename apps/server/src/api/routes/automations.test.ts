import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createAutomation } from "@clanki/engine/automations/registry";
import type { AutomationDefinition, AutomationStep } from "@clanki/contracts/automations/types";
import { createEntity } from "@clanki/ontology/entities";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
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

const modelChoice = { provider: "claude", model: "small" };

const database = setUpTestDatabase();
let id: string;

beforeEach(async () => {
  const userId = await createTestUser(database.db);
  const input = { name: "On order", enabled: true, definition, modelChoice };
  id = String((await runEffect(createAutomation(userId, input))).id);
});
afterEach(() => stopServices());

const call = async (method: "PATCH" | "DELETE", automationId: string, body?: unknown) => {
  const response = await callApi(automationRoute, method, { params: { id: automationId }, body });
  const answer: unknown = await response.json();
  return { status: response.status, body: answer };
};

it("changes only the fields it gets, and deletes", async () => {
  expect(await call("PATCH", id, { name: "Orders" })).toMatchObject({
    status: 200,
    body: { data: { name: "Orders", enabled: true, definition, modelChoice } },
  });
  expect(await call("DELETE", id)).toStrictEqual({
    status: 200,
    body: { data: { deleted: true } },
  });
  expect(await call("PATCH", id, { name: "Orders" })).toStrictEqual({
    status: 404,
    body: { error: { code: "automation_not_found", message: `Automation ${id} not found` } },
  });
  const invalid = { definition: { ...definition, steps: [notify, notify] } };
  expect((await call("PATCH", id, invalid)).status).toBe(404);
});

it("changes the model, to one of a provider that exists", async () => {
  const other = { provider: "grok", model: null };
  expect(await call("PATCH", id, { modelChoice: other })).toMatchObject({
    status: 200,
    body: { data: { name: "On order", modelChoice: other } },
  });
  const unknown = { provider: "x", model: null };
  expect(await call("PATCH", id, { modelChoice: unknown })).toMatchObject({ status: 404 });
});

it("refuses a definition that contradicts itself, and says why", async () => {
  const body = { definition: { ...definition, steps: [notify, notify] } };
  expect(await call("PATCH", id, body)).toStrictEqual({
    status: 400,
    body: { error: { code: "validation_error", message: 'Duplicate step key "notify"' } },
  });
});

const clause = { field: "title", op: "neq", value: "lamp" };

it.each<[string, object, string]>([
  [
    "in the filter",
    { trigger: { ...definition.trigger, filter: { any: [clause] } } },
    "trigger.filter.any",
  ],
  [
    "in a clause",
    { trigger: { ...definition.trigger, filter: { all: [{ ...clause, not: true }] } } },
    "trigger.filter.all.0.not",
  ],
  [
    "in the trigger",
    { trigger: { ...definition.trigger, filters: { all: [clause] } } },
    "trigger.filters",
  ],
  ["next to the trigger", { filter: { all: [clause] } }, "filter"],
])("refuses an unknown key %s, which could be a filter", async (_, change, path) => {
  const message = `definition.${path}: Unrecognized key`;

  expect(await call("PATCH", id, { definition: { ...definition, ...change } })).toStrictEqual({
    status: 400,
    body: { error: { code: "validation_error", message } },
  });
});

const filterOn = (field: string) => ({
  definition: {
    ...definition,
    trigger: { ...definition.trigger, filter: { all: [{ ...clause, field }] } },
  },
});

it("refuses a filter on a column that the entity does not have", async () => {
  await runEffect(
    createEntity({ name: "order", columns: [{ name: "title", type: "text", required: false }] }),
  );

  expect(await call("PATCH", id, filterOn("titel"))).toStrictEqual({
    status: 400,
    body: {
      error: {
        code: "validation_error",
        message: 'Unknown column "titel" in the filter on "order"',
      },
    },
  });
  expect(await call("PATCH", id, filterOn("title"))).toMatchObject({ status: 200 });
});

it("answers with an error that tells nothing when the database fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await database.db.run("ALTER TABLE automations RENAME TO gone");

  expect(await call("PATCH", id, { name: "Orders" })).toStrictEqual({
    status: 500,
    body: { error: { code: "internal_error", message: "Something went wrong in Clanki" } },
  });
  expect(log).toHaveBeenCalledOnce();
});
