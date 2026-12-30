import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { EntityQueries } from "@clanki/db/entity-queries";
import { Db } from "@clanki/db/service";
import { ConnectedTools } from "@clanki/engine/automations";

import type { ToolFailed } from "@clanki/providers";

import { createOwnTools } from "./server.ts";

const definition = {
  version: 1,
  trigger: {
    type: "row.created",
    entity: "book",
    filter: { all: [{ field: "title", op: "eq", value: "A" }] },
  },
  steps: [
    {
      key: "ask",
      type: "run_agent",
      when: { path: "trigger.row", op: "neq", value: 1 },
      prompt: "Sort it",
      context: [
        { source: "path", path: "trigger.row", fields: ["a"], exclude: ["b"], label: "Row" },
        { source: "entity_row", entity: "book", rowId: 1 },
      ],
      outputSchema: { type: "object" },
    },
    { key: "look", type: "start_task", brief: "Look for new books" },
    { key: "add", type: "insert_row", entity: "book", values: { title: "A" } },
    { key: "change", type: "update_row", entity: "book", rowId: "steps.add.id", values: { a: 1 } },
    { key: "keep", type: "upsert_row", entity: "book", matchOn: { a: 1 }, values: { b: null } },
    { key: "tell", type: "webhook", url: "https://a.example", method: "PUT", headers: { a: "b" } },
    { key: "ring", type: "send_notification", title: "Sorted", message: "It is done" },
    {
      key: "note",
      type: "call_tool",
      serverId: "a",
      tool: "add",
      input: { text: "A", tags: ["b"] },
    },
  ],
};
const automation = { name: "Sort", description: "Sorts books", enabled: false, definition };
const columns = [{ name: "title", type: "text", required: true, description: "On the cover" }];
const inputs = {
  list_entities: {},
  create_entity: { name: "book", description: "Books I own", columns },
  modify_entity: {
    name: "book",
    description: "Books I own",
    addColumns: columns,
    columnDescriptions: { pages: "How many" },
  },
  change_column_type: { entity: "book", column: "pages", from: "text", to: "integer" },
  list_links: {},
  create_link: { source: "book", target: "shelf", linkName: "place", required: true },
  query_rows: { sql: "SELECT id FROM entity_book WHERE title = ? LIMIT ?", params: ["A", 5] },
  list_automations: {},
  get_automation: { id: 1 },
  list_automation_runs: { automationId: 1, status: "failed", limit: 5 },
  get_connected_tool: { name: "notes__add" },
  list_servers: {},
  offer_server: { server: "linear" },
  create_automation: automation,
  update_automation: { id: 1, ...automation },
  delete_automation: { id: 1 },
  list_apps: {},
  save_app: {
    action: "change",
    name: "my-books",
    brief: "Show my books",
    tables: ["book"],
    icon: { symbol: "book", color: "blue" },
  },
  set_app_icon: { name: "my-books", icon: { symbol: "star", color: "green" } },
  delete_app: { name: "my-books" },
  save_note: { topic: "mail language", text: "Prefers Dutch" },
  remove_note: { topic: "mail language" },
};

function variants(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return [
      [],
      null,
      Array.from({ length: 101 }, () => items[0]),
      ...items.flatMap((item, index) =>
        variants(item).map((changed) => items.with(index, changed)),
      ),
    ];
  }
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value);
    return [
      null,
      { ...value, "Unknown field": { a: 1 } },
      ...fields.flatMap(([name, field]) => [
        Object.fromEntries(fields.filter(([other]) => other !== name)),
        ...variants(field).map((changed) => ({ ...value, [name]: changed })),
      ]),
    ];
  }
  const texts = ["", "a", "A b", "x".repeat(121), "x".repeat(2001)];
  return [null, true, 0, -1, 1.5, 21, 1001, ...texts, [], {}];
}

const withoutUnknown = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, field: unknown) => (key === "Unknown field" ? undefined : field)),
  );

const notPartOfThis = () => Effect.die(new Error("Not part of this test"));
const services = Layer.mergeAll(
  Layer.succeed(Db, { query: notPartOfThis }),
  Layer.succeed(ConnectedTools, { describe: notPartOfThis, call: notPartOfThis }),
  EntityQueries.layer,
);
const createTools = () =>
  createOwnTools("owner", { provider: "claude", model: null }, { notes: null }).map((tool) => ({
    ...tool,
    execute: (input: unknown) => {
      const running: Effect.Effect<
        unknown,
        ToolFailed,
        Layer.Success<typeof services>
      > = tool.execute(input, new AbortController().signal, "call-1");
      return Effect.provide(running, services);
    },
  }));

it("tells the model exactly what the check of each tool accepts, and its defaults", async () => {
  const tools = createTools();
  const samples = new Map<string, unknown>(Object.entries(inputs));
  const differences: unknown[] = [];
  for (const { name, inputSchema } of tools) {
    const { validate, jsonSchema } = inputSchema["~standard"];
    const told = z.fromJSONSchema(jsonSchema.input({ target: "draft-2020-12" }));
    const sample = samples.get(name);
    expect(told.safeParse(sample).success).toBe(true);
    for (const input of [sample, ...variants(sample)]) {
      const expected = told.safeParse(input);
      const checked = await validate(input);
      const accepted = checked.issues ? null : withoutUnknown(checked.value);
      const promised = expected.success ? withoutUnknown(expected.data) : null;
      if (JSON.stringify(accepted) !== JSON.stringify(promised)) {
        differences.push({ name, input: JSON.stringify(input), accepted, promised });
      }
    }
  }
  expect(differences).toStrictEqual([]);
});

it("refuses input that does not match without the gate too, also when the check answers later", async () => {
  const tools = createTools();
  // Some tools share a check.
  for (const check of new Set(tools.map(({ inputSchema }) => inputSchema["~standard"]))) {
    const { validate } = check;
    vi.spyOn(check, "validate").mockImplementation((input) => Promise.resolve(validate(input)));
  }

  for (const { name, execute } of tools) {
    const running = Effect.runPromise(execute("evil"));
    await expect(running).rejects.toMatchObject({
      _tag: "ToolFailed",
      message: `${name} got input that does not match its schema`,
    });
  }
});
