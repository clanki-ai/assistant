import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { Db } from "@clanki/db/service";

import { createAgentTools } from "./server.ts";

/** Input with every field, for each tool. */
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
      tools: ["list_rows"],
      maxIterations: 5,
    },
    { key: "add", type: "insert_row", entity: "book", values: { title: "A" } },
    { key: "change", type: "update_row", entity: "book", rowId: "steps.add.id", values: { a: 1 } },
    { key: "keep", type: "upsert_row", entity: "book", matchOn: { a: 1 }, values: { b: null } },
    { key: "tell", type: "webhook", url: "https://a.example", method: "PUT", headers: { a: "b" } },
  ],
};
const automation = { name: "Sort", description: "Sorts books", enabled: false, definition };
const columns = [{ name: "title", type: "text", required: true }];
const inputs = {
  list_entities: {},
  create_entity: { name: "book", columns },
  modify_entity: { name: "book", addColumns: columns },
  list_links: {},
  create_link: { source: "book", target: "shelf", linkName: "place", required: true },
  insert_rows: { entity: "book", rows: [{ title: "A", pages: 3 }] },
  list_rows: { entity: "book", sort: "title", order: "desc", limit: 5, filters: { title: "A" } },
  update_row: { entity: "book", rowId: 1, values: { title: "A", pages: 3 } },
  delete_row: { entity: "book", rowId: 1 },
  list_automations: {},
  get_automation: { id: 1 },
  create_automation: automation,
  update_automation: { id: 1, ...automation },
  delete_automation: { id: 1 },
};

/** Every input that differs from this one in a single place. */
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

/** Without the unknown fields, which the checks leave out and the description lets through. */
const withoutUnknown = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, field: unknown) => (key === "Unknown field" ? undefined : field)),
  );

const createTools = () =>
  Effect.runPromise(
    Effect.provideService(createAgentTools("owner"), Db, {
      query: () => Effect.die(new Error("Not part of this test")),
    }),
  );

it("tells the model exactly what the check of each tool accepts, and its defaults", async () => {
  const tools = await createTools();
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
  const tools = await createTools();
  // Some tools share a check.
  for (const check of new Set(tools.map(({ inputSchema }) => inputSchema["~standard"]))) {
    const { validate } = check;
    vi.spyOn(check, "validate").mockImplementation((input) => Promise.resolve(validate(input)));
  }

  const { signal } = new AbortController();
  for (const { name, execute } of tools) {
    const running = Effect.runPromise(execute("evil", { callId: "call-1", signal }));
    await expect(running).rejects.toMatchObject({
      _tag: "ToolFailed",
      message: `${name} got input that does not match its schema`,
    });
  }
});
