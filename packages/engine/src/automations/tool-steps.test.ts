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
import { createAutomation, updateAutomation } from "./registry.ts";
import { findLatestAutomationRun, listAutomationRuns } from "./runs.ts";
import { automationsWith, handleRun } from "../testing/automations.ts";

const text = { type: "string" };
const count = { type: "integer" };
const createNoteInput = {
  type: "object",
  properties: { title: text, count, tags: { type: "array", items: text } },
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
  ["read_page", { input: {}, output: null }],
]);
const testServices = Layer.merge(
  automationsWith(),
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

const trigger = Effect.fnUntraced(function* (id: number, subject: string) {
  yield* insertRows("mail", [{ subject }]).pipe(
    Effect.provideService(RowSource, { type: "api", userId }),
  );
  const loadRun = findLatestAutomationRun(id);
  const run = yield* loadRun;
  assert(run);
  return { loadRun, ...handleRun(run) };
});

const start = (steps: AutomationStep[]) =>
  Effect.flatMap(create(steps), ({ id }) => trigger(id, "Milk"));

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

it.effect("tells the user in plain words that a page could not be opened", () =>
  Effect.gen(function* () {
    const input = { address: "https://post.example/" };
    const { id } = yield* create([
      { key: "look", type: "call_tool", serverId: "browser", tool: "read_page", input },
    ]);
    yield* insertRows("mail", [{}]).pipe(Effect.provideService(RowSource, { type: "api", userId }));
    const run = yield* findLatestAutomationRun(id);
    assert(run);
    callTool.mockReturnValueOnce(
      Effect.fail(new AppError("The page took too long to open.", "page_unreadable", 502)),
    );

    const { execute, recordFailure } = handleRun(run);
    yield* recordFailure(yield* Effect.flip(execute));

    const [listed] = yield* listAutomationRuns(id, { limit: 1 });
    expect(listed?.error).toBe("Step 1 failed: The page could not be opened.");
  }).pipe(Effect.provide(testServices)),
);

/** What the step `read` gives in a new run, in which the tool answers this. */
const readAgain = Effect.fnUntraced(function* (id: number, told: string) {
  callTool.mockReturnValueOnce(answer(null, told));
  const { execute, loadRun } = yield* trigger(id, "Milk");
  yield* execute;
  return (yield* loadRun)?.stepResults?.read;
});

const read = step("read", { page: 1 }, "ping");

it.effect("tells whether an answer changed since the last run, with the earlier text", () =>
  Effect.gen(function* () {
    const { id } = yield* create([read]);

    expect(yield* readAgain(id, "Sent")).toMatchObject({ changed: true, previousText: null });
    expect(yield* readAgain(id, "Sent")).toMatchObject({ changed: false, previousText: null });
    expect(yield* readAgain(id, "Here")).toMatchObject({ changed: true, previousText: "Sent" });
  }).pipe(Effect.provide(testServices)),
);

it.effect("compares with the last answer when runs after it were skipped or failed", () =>
  Effect.gen(function* () {
    const when = { path: "trigger.row.subject", op: "eq", value: "Milk" } as const;
    const { id } = yield* create([{ ...read, when }]);
    yield* readAgain(id, "Sent");

    const skipped = yield* trigger(id, "Bread");
    yield* skipped.execute;
    expect(yield* skipped.loadRun).toMatchObject({ stepResults: { read: { skipped: true } } });
    const failed = yield* trigger(id, "Milk");
    callTool.mockReturnValueOnce(Effect.fail(new NonRetryableJobError("Broken")));
    yield* Effect.flip(failed.execute);

    expect(yield* readAgain(id, "Here")).toMatchObject({ changed: true, previousText: "Sent" });
  }).pipe(Effect.provide(testServices)),
);

it.effect("tells a change again when the run that saw it failed in a later step", () =>
  Effect.gen(function* () {
    const { id } = yield* create([read, step("note", { title: "a" })]);
    const runWith = Effect.fnUntraced(function* (told: string, note: ReturnType<typeof callTool>) {
      callTool.mockImplementation(({ tool }) => (tool === "ping" ? answer(null, told) : note));
      const { execute, recordFailure, loadRun } = yield* trigger(id, "Milk");
      yield* execute.pipe(Effect.catch(recordFailure));
      return yield* loadRun;
    });

    yield* runWith("Sent", answer({ note: {} }));
    const failed = yield* runWith("Here", Effect.fail(new NonRetryableJobError("Limit reached")));
    expect(failed?.status).toBe("failed");

    expect(yield* runWith("Here", answer({ note: {} }))).toMatchObject({
      status: "success",
      stepResults: { read: { changed: true, previousText: "Sent" } },
    });
  }).pipe(Effect.provide(testServices)),
);

it.effect("does not compare with the answer from before the step was edited", () =>
  Effect.gen(function* () {
    const { id, definition } = yield* create([read]);
    yield* readAgain(id, "Sent");

    const steps = [step("read", { page: 2 }, "ping")];
    yield* updateAutomation(id, userId, { definition: { ...definition, steps } });

    expect(yield* readAgain(id, "Sent")).toMatchObject({ changed: true, previousText: null });
  }).pipe(Effect.provide(testServices)),
);

it.effect("lets later steps use whether the answer changed, and the earlier text", () =>
  Effect.gen(function* () {
    const when = { path: "steps.read.changed", op: "truthy" } as const;
    const { id } = yield* create([
      read,
      { ...step("note", { title: "{{steps.read.previousText}} to {{steps.read.text}}" }), when },
    ]);
    for (const told of ["Sent", "Sent", "Here"]) {
      callTool.mockImplementation(({ tool }) =>
        tool === "ping" ? answer(null, told) : answer({ note: {} }),
      );
      yield* (yield* trigger(id, "Milk")).execute;
    }

    const notes = callTool.mock.calls.flatMap(([call]) =>
      call.tool === "create_note" ? [call.input] : [],
    );
    expect(notes).toStrictEqual([{ title: " to Sent" }, { title: "Sent to Here" }]);
    const error = yield* Effect.flip(
      create([read, step("note", { title: "a", count: "{{steps.read.changed}}" })]),
    );
    expect(error.message).toMatch(/which is boolean/);
  }).pipe(Effect.provide(testServices)),
);
