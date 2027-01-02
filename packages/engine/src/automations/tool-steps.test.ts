import { expect, it } from "@effect/vitest";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { assert, beforeEach, vi } from "vite-plus/test";

import type { AutomationStep } from "@clanki/contracts/automations/types";
import { AppError } from "@clanki/contracts/errors";
import {
  createTestUser,
  runWithDb,
  setUpTestDatabase,
  testServices as databaseServices,
} from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { NonRetryableJobError } from "../jobs/index.ts";
import { ConnectedTools, type ToolSchemas } from "./connected-tools.ts";
import type { StepServices } from "./executor.ts";
import { createAutomation } from "./registry.ts";
import { findLatestAutomationRun, listAutomationRuns } from "./runs.ts";
import { automationsWith, handleRun } from "../testing/automations.ts";

const text = { type: "string" };
const count = { type: "integer" };
const createNoteInput = {
  type: "object",
  properties: {
    title: text,
    count,
    isRead: { type: "boolean" },
    tags: { type: "array", items: text },
  },
  required: ["title"],
};
const noteOutput = {
  type: "object",
  properties: { note: { type: "object", properties: { id: text } } },
  required: ["note"],
};

const callTool = vi.fn<Context.Service.Shape<typeof ConnectedTools>["call"]>();
const offered = new Map<string, ToolSchemas>([
  ["create_note", { input: createNoteInput, output: noteOutput }],
  ["ping", { input: {}, output: null }],
  ["read_page", { input: { type: "object", required: ["address"] }, output: null }],
]);
const useWebsite = vi.fn<StepServices["useWebsite"]>();
const testServices = Layer.merge(
  automationsWith({ useWebsite }),
  Layer.succeed(ConnectedTools, {
    describe: (_userId, { tool }) => Effect.succeed(offered.get(tool) ?? null),
    call: callTool,
  }),
).pipe(Layer.provideMerge(databaseServices));
const database = setUpTestDatabase();
let userId: string;

beforeEach(async () => {
  callTool.mockReset();
  userId = await createTestUser(database.db);
  const column = { required: false };
  const columns = [
    { ...column, name: "subject", type: "text" as const },
    { ...column, name: "size", type: "integer" as const },
    { ...column, name: "is_read", type: "boolean" as const },
  ];
  await runWithDb(createEntity({ name: "mail", columns }));
});

const step = (
  key: string,
  input: Record<string, unknown>,
  tool = "create_note",
): AutomationStep => ({ key, type: "call_tool", serverId: "notes", tool, input });

const create = (steps: AutomationStep[]) =>
  createAutomation(userId, {
    name: "On mail",
    modelChoice: { provider: "claude", model: null },
    enabled: true,
    definition: { version: 1, trigger: { type: "row.created", entity: "mail" }, steps },
  });

const start = Effect.fnUntraced(function* (steps: AutomationStep[]) {
  const { id } = yield* create(steps);
  yield* insertRows("mail", [{ subject: "Milk", is_read: false }]).pipe(
    Effect.provideService(RowSource, { type: "api", userId }),
  );
  const loadRun = findLatestAutomationRun(id);
  const run = yield* loadRun;
  assert(run);
  return { loadRun, execute: handleRun(run).execute };
});

const answer = (structured: Record<string, unknown> | null, told = "Done") =>
  Effect.succeed({ text: told, structured });

it.effect.each<[string, Record<string, unknown>, RegExp]>([
  ["an unknown field", { title: "a", titel: "a" }, /input\.titel does not exist/],
  [
    "a column of another type",
    { title: "a", count: "{{trigger.row.subject}}" },
    /input\.count must be integer, not \{\{trigger\.row\.subject\}\}, which is string/,
  ],
  [
    "an unknown column",
    { title: "{{trigger.row.sender}}" },
    /there is no \{\{trigger\.row\.sender/,
  ],
  ["an answer of another type", { title: "{{steps.first.output.note}}" }, /which is object/],
  ["an unknown answer", { title: "{{steps.first.output.id}}" }, /does not answer with "id"/],
])("refuses to save %s", ([, input, message]) =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(
      create([step("first", { title: "a" }), step("second", input)]),
    );

    expect(error).toMatchObject({ code: "validation_error" });
    expect(error.message).toMatch(message);
  }).pipe(Effect.provide(testServices)),
);

it.effect("refuses a tool that is not offered", () =>
  Effect.gen(function* () {
    const missing = yield* Effect.flip(create([step("a", { title: "a" }, "delete_note")]));

    expect(missing.message).toMatch(/no connected server/);
  }).pipe(Effect.provide(testServices)),
);

it.effect("sends values with their own type, and uses the answer in the next call", () =>
  Effect.gen(function* () {
    const { execute, loadRun } = yield* start([
      step("first", {
        title: "{{trigger.row.subject}}",
        count: "{{trigger.rowId}}",
        tags: ["from {{trigger.entity}}"],
      }),
      step("ping", {}, "ping"),
      step("last", { title: "{{steps.first.output.note.id}}, {{steps.ping.output.items.0.id}}" }),
    ]);
    callTool
      .mockReturnValueOnce(answer({ note: { id: "n1" } }))
      .mockReturnValueOnce(answer(null, '{"items":[{"id":7}]}'))
      .mockReturnValueOnce(answer({ note: { id: "n2" } }));

    yield* execute;

    const call = {
      userId,
      serverId: "notes",
      tool: "create_note",
    };
    expect(callTool.mock.calls).toMatchObject([
      [{ ...call, input: { title: "Milk", count: 1, tags: ["from mail"] } }],
      [{ ...call, tool: "ping", input: {} }],
      [{ ...call, input: { title: "n1, 7" } }],
    ]);
    expect(yield* loadRun).toMatchObject({
      status: "success",
      stepResults: { last: { output: { note: { id: "n2" } }, text: "Done" } },
    });
  }).pipe(Effect.provide(testServices)),
);

it.effect("sends a yes/no column of the trigger and of a saved row as a boolean", () =>
  Effect.gen(function* () {
    const { execute } = yield* start([
      step("first", { title: "a", isRead: "{{trigger.row.is_read}}" }),
      {
        key: "mark",
        type: "update_row",
        entity: "mail",
        rowId: "{{trigger.rowId}}",
        values: { is_read: true },
      },
      {
        ...step("last", { title: "b", isRead: "{{steps.mark.row.is_read}}" }),
        when: { path: "steps.mark.row.is_read", op: "eq", value: true },
      },
    ]);
    callTool.mockImplementation(() => answer({ note: {} }));

    yield* execute;

    expect(callTool.mock.calls.map(([{ input }]) => input)).toStrictEqual([
      { title: "a", isRead: false },
      { title: "b", isRead: true },
    ]);
  }).pipe(Effect.provide(testServices)),
);

it.effect("leaves out an empty value, which counts as missing for a required field", () =>
  Effect.gen(function* () {
    const optional = yield* start([step("a", { title: "a", count: "{{trigger.row.size}}" })]);
    callTool.mockReturnValueOnce(answer({ note: {} }));
    yield* optional.execute;
    expect(callTool.mock.lastCall?.[0].input).toStrictEqual({ title: "a" });

    const required = yield* start([
      step("ping", {}, "ping"),
      step("a", { title: "{{steps.ping.output.id}}" }),
    ]);
    callTool.mockReturnValueOnce(answer({ id: null }));
    expect((yield* Effect.flip(required.execute)).message).toMatch(/input\.title is missing/);
  }).pipe(Effect.provide(testServices)),
);

it.effect(
  "does not call a tool with input that turns out wrong, nor go on after a wrong answer",
  () =>
    Effect.gen(function* () {
      const wrongInput = yield* start([
        step("ping", {}, "ping"),
        step("a", { title: "{{steps.ping.output.id}}" }),
      ]);
      callTool.mockReturnValueOnce(answer({ id: 7 }));
      const inputError = yield* Effect.flip(wrongInput.execute);
      expect(inputError).toBeInstanceOf(NonRetryableJobError);
      expect(inputError.message).toMatch(/was not called, because input\.title must be string/);
      expect(callTool).toHaveBeenCalledOnce();

      const wrongOutput = yield* start([step("a", { title: "a" })]);
      callTool.mockReturnValueOnce(answer({ note: { id: 5 } }));
      const outputError = yield* Effect.flip(wrongOutput.execute);
      expect(outputError).toBeInstanceOf(NonRetryableJobError);
      expect(outputError.message).toMatch(/output\.note\.id must be string/);
    }).pipe(Effect.provide(testServices)),
);

it.effect("tries again only when the server did not get the call", () =>
  Effect.gen(function* () {
    const { execute, loadRun } = yield* start([step("a", { title: "a" })]);

    callTool.mockReturnValueOnce(Effect.fail(new AppError("Offline", "mcp_unavailable", 502)));
    const offline = yield* Effect.flip(execute);
    expect(offline).not.toBeInstanceOf(NonRetryableJobError);

    // The process ends during the call.
    callTool.mockReturnValueOnce(Effect.interrupt);
    yield* Effect.exit(execute);
    expect(yield* loadRun).toMatchObject({ status: "running" });

    const cutOff = yield* Effect.flip(execute);
    expect(cutOff).toBeInstanceOf(NonRetryableJobError);
    expect(cutOff.message).toMatch(/may have taken effect/);
    // So that a service can see that it is the same call.
    const [first, second] = callTool.mock.calls.map(([{ id }]) => id);
    expect(first).toBe(second);
    expect(callTool).toHaveBeenCalledTimes(2);
  }).pipe(Effect.provide(testServices)),
);

const openPageOfRow = Effect.fnUntraced(function* (subject: string | null) {
  const input = { address: "{{trigger.row.subject}}" };
  const { id } = yield* create([
    { key: "look", type: "call_tool", serverId: "browser", tool: "read_page", input },
  ]);
  yield* insertRows("mail", [{ subject }]).pipe(
    Effect.provideService(RowSource, { type: "api", userId }),
  );
  const run = yield* findLatestAutomationRun(id);
  assert(run);
  return {
    ...handleRun(run),
    loadListed: Effect.map(listAutomationRuns(id, { limit: 1 }), ([listed]) => listed),
  };
});

it.effect("tells the user in plain words why a page was not opened", () =>
  Effect.gen(function* () {
    const { execute, recordFailure, loadListed } = yield* openPageOfRow("https://post.example/");
    callTool.mockReturnValueOnce(
      Effect.fail(new AppError("The page took too long to open.", "page_unreadable", 502)),
    );
    yield* recordFailure(yield* Effect.flip(execute));
    expect((yield* loadListed)?.error).toBe("Step 1 failed: The page could not be opened.");

    const empty = yield* openPageOfRow(null);
    const error = yield* Effect.flip(empty.execute);
    expect(error).toBeInstanceOf(NonRetryableJobError);
    yield* empty.recordFailure(error);
    expect((yield* empty.loadListed)?.error).toBe(
      "Step 1 failed: The item has no web address to open.",
    );
  }).pipe(Effect.provide(testServices)),
);

const lookUp = (address: string): AutomationStep => ({
  key: "look",
  type: "use_website",
  address,
  goal: "The status",
  values: { code: "{{trigger.row.subject}}", size: "{{trigger.row.size}}", country: "NL" },
});

it.effect("gives a website only the approved values of the row that are not empty", () =>
  Effect.gen(function* () {
    const page = { address: "https://post.example/", title: "", text: "Delivered" };
    useWebsite.mockReturnValueOnce(Effect.succeed({ ...page, isFound: true, problem: null }));
    const { execute, loadRun } = yield* start([lookUp("https://post.example/")]);

    yield* execute;

    expect(useWebsite.mock.lastCall?.[0]).toMatchObject({
      address: "https://post.example/",
      goal: "The status",
    });
    expect(useWebsite.mock.lastCall?.[0].values).toStrictEqual({ code: "Milk", country: "NL" });
    expect(yield* loadRun).toMatchObject({ stepResults: { look: { text: "Delivered" } } });
  }).pipe(Effect.provide(testServices)),
);

it.effect("does not try again when the row has no web address to look something up on", () =>
  Effect.gen(function* () {
    const { execute } = yield* start([lookUp("{{trigger.row.subject}}")]);

    const error = yield* Effect.flip(execute);

    expect(error).toBeInstanceOf(NonRetryableJobError);
    expect(error.message).toContain("no web address");
  }).pipe(Effect.provide(testServices)),
);
