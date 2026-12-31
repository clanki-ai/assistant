import { expect, it } from "vite-plus/test";

import { PLAIN_ICON } from "@clanki/contracts/apps/icon";
import type { AppSummary } from "@clanki/contracts/apps/types";
import type { AutomationRecord } from "@clanki/contracts/automations/types";

import { compareTexts } from "./diff.ts";
import { parseToolApprovalDetails } from "./parse.ts";
import { describeRest, markTables, splitHidden, splitLongText, toClearName } from "./text.ts";
import type { Inline } from "./types.ts";
import { type ApprovalView, getApprovalView } from "./view.ts";

const agent = {
  key: "read",
  type: "run_agent",
  prompt: "Find the carrier.",
  context: [{ source: "path", path: "trigger.row", fields: ["subject"] }],
  outputSchema: { type: "object", properties: { carrier: { type: "string" } } },
};
const insert = {
  key: "save",
  type: "insert_row",
  entity: "parcel",
  values: { carrier: "{{steps.read.carrier}}", note: "From {{trigger.row.subject}}" },
};
const webhook = { key: "send", type: "webhook", url: "https://hooks.example.com/in" };
const definition = {
  version: 1,
  trigger: { type: "row.created", entity: "email" },
  steps: [agent, insert, webhook],
};

const notes = { id: "server-1", name: "Notes", host: "notes.example" };

function view(
  name: string,
  input: unknown,
  current: AutomationRecord | null = null,
  app: AppSummary | null = null,
) {
  const call = { type: "tool-call", id: "1", name, input, state: "waiting" } as const;
  return getApprovalView(call, parseToolApprovalDetails(name, input), current, [notes], app);
}

const write = (text: Inline) =>
  text
    .map((piece) =>
      typeof piece === "string"
        ? piece
        : "table" in piece
          ? `[table ${piece.table}]`
          : `[${"name" in piece ? piece.name : piece.code}]`,
    )
    .join("");

const signs = { added: "+ ", removed: "- " };

const printBlock = (block: ApprovalView["blocks"][number]) => {
  switch (block.type) {
    case "warning":
      return [`! ${write(block.text)}`];
    case "values":
      return block.values.map(
        ({ name, value, change }) => `${change ? signs[change] : ""}${name}: ${write(value)}`,
      );
    case "diff":
      return block.parts.map(({ pieces, isFolded }) => {
        const text = pieces.map(({ text: piece, change }) =>
          change ? `{${signs[change]}${piece}}` : piece,
        );
        return isFolded ? `(${describeRest(text, "unchanged")})` : text.join("");
      });
    default: {
      const text = typeof block.text === "string" ? block.text : write(block.text);
      return [`${block.change ? signs[block.change] : ""}${text}`];
    }
  }
};

/** As a reader would see it. */
function print({ steps, blocks }: Pick<ApprovalView, "steps" | "blocks">): string[] {
  return [
    ...blocks.flatMap((block) => printBlock(block)),
    ...steps.flatMap(({ title, number, change, blocks: inside }) => [
      `${change ? signs[change] : ""}${number ?? "*"} ${write(title)}`,
      ...inside.flatMap((block) => printBlock(block)),
    ]),
  ];
}

function record(steps: unknown[]): AutomationRecord {
  const input = { name: "Track parcels", definition: { ...definition, steps } };
  const details = parseToolApprovalDetails("create_automation", input);
  if (details.kind !== "create_automation") {
    throw new Error("The automation is not valid");
  }
  const now = new Date(0);
  return {
    id: 12,
    modelChoice: { provider: "claude", model: null },
    userId: "me",
    description: null,
    createdAt: now,
    updatedAt: now,
    nextRunAt: null,
    ...details.input,
  };
}

const update = (steps: unknown[], current: unknown[]) =>
  print(
    view("update_automation", { id: 12, definition: { ...definition, steps } }, record(current)),
  );

it("tells what a new automation does, and where data goes", () => {
  expect(print(view("create_automation", { name: "Track parcels", definition }))).toStrictEqual([
    "* Starts when something is added to [table Email]",
    "1 Ask the AI",
    "Reads [Subject] of the [table Email]",
    "Find the carrier.",
    "Carrier: text",
    "2 Add an item to [table Parcel]",
    "Carrier: [Carrier] from step 1",
    "Note: “From ” [Subject] of the [table Email]",
    "3 Send data to [hooks.example.com]",
    "Sends it to [https://hooks.example.com/in]",
    "! This address gets the whole [table Email] item, and the results of all earlier steps.",
  ]);
});

it("sums up a new automation, and names each step that sends data to others", () => {
  const call = { key: "note", type: "call_tool", serverId: "server-1", tool: "create_note" };
  const steps = [agent, insert, webhook, call];
  const input = { name: "Track parcels", definition: { ...definition, steps } };
  const on = view("create_automation", input);
  const off = view("create_automation", { ...input, enabled: false });

  expect(on.hasFoldedSteps).toBe(true);
  expect(write(on.summary)).toBe(
    "Runs by itself when something is added to [table Email], without asking again.",
  );
  expect(write(off.summary)).toBe(
    "Runs by itself when something is added to [table Email], once you turn it on.",
  );
  expect(on.warnings.map((warning) => write(warning))).toStrictEqual([
    "Send data to [hooks.example.com]",
    "Use [Create note] from [Notes]",
  ]);
});

it("names the server of a tool from what is connected, and shows all of the input", () => {
  const call = {
    key: "note",
    type: "call_tool",
    serverId: "server-1",
    tool: "create_note",
    input: { note: { title: "{{trigger.row.subject}}", tags: ["mail", 1] } },
  };
  const steps = [call, { ...call, key: "other", serverId: "Notes", input: {} }];
  const input = { name: "Notes", definition: { ...definition, steps } };

  expect(print(view("create_automation", input)).slice(1)).toStrictEqual([
    "1 Use [Create note] from [Notes]",
    "Sends this to [notes.example]",
    "Note › Title: [Subject] of the [table Email]",
    "Note › Tags › 0: mail",
    "Note › Tags › 1: 1",
    "! Clanki does not ask you before each of these calls.",
    "2 Use [Create note] from a service that is not connected",
    "Sends this",
    "! Clanki does not ask you before each of these calls.",
  ]);
});

const printSteps = (...steps: unknown[]) =>
  print(view("create_automation", { name: "Look", definition: { ...definition, steps } }));

it("shows which tables a step can look in, and who may get what it finds there", () => {
  const look = { ...agent, tables: ["icloud_event", "parcel"] };
  const reads = "Can look up everything in [table Icloud event], [table Parcel]";

  const sent = printSteps(look, insert, webhook);
  expect(sent).toContain(reads);
  expect(sent).toContain("! What it finds there can be in what step 3 sends.");
  const inside = printSteps(webhook, look, insert);
  expect(inside).toContain(reads);
  expect(inside.join("\n")).not.toContain("What it finds there");
});

it("shows the whole brief of a task that an automation starts", () => {
  const trigger = { type: "schedule", cron: "0 8 * * *", timeZone: "Europe/Amsterdam" };
  const brief = `Read my mail since {{trigger.previousAt}}.\n${"Look well.\n".repeat(50)}The end.`;
  const steps = [{ key: "look", type: "start_task", brief }];
  const input = { name: "Morning mail", definition: { version: 1, trigger, steps } };

  const [, step] = view("create_automation", input).steps;

  expect(step?.title).toStrictEqual(["Start a background task"]);
  expect(step?.blocks).toMatchObject([
    { text: brief, isWhole: true },
    { text: [{ code: "{{trigger.previousAt}}" }, " becomes ", "the time of the previous run"] },
    { text: ["Reports to you in the chat"] },
  ]);
});

it("tells when a scheduled automation runs, and what it sends", () => {
  const trigger = { type: "schedule", cron: "0 8 * * 1-5", timeZone: "Europe/Amsterdam" };
  const add = { ...insert, values: { since: "{{trigger.previousAt}}" } };
  const input = { name: "Digest", definition: { ...definition, trigger, steps: [webhook, add] } };

  expect(print(view("create_automation", input))).toStrictEqual([
    "* Starts every weekday at 08:00, Amsterdam time",
    "1 Send data to [hooks.example.com]",
    "Sends it to [https://hooks.example.com/in]",
    "! This address gets the times of the schedule.",
    "2 Add an item to [table Parcel]",
    "Since: the time of the previous run",
  ]);
});

const eachOpenParcel = {
  version: 1,
  trigger: { type: "schedule", cron: "0 * * * *", timeZone: "Europe/Amsterdam" },
  forEach: {
    entity: "parcel",
    filter: { all: [{ field: "status", op: "neq", value: "delivered" }] },
  },
};

it("tells when an automation runs, and for which items", () => {
  const change = {
    key: "change",
    type: "update_row",
    entity: "parcel",
    rowId: "{{each.rowId}}",
    values: { checked: "{{trigger.scheduledAt}}", note: "{{each.row.code}}" },
  };
  const shown = view("create_automation", {
    name: "Check",
    definition: { ...eachOpenParcel, steps: [change] },
  });

  expect(write(shown.summary)).toBe(
    "Runs by itself every hour, Amsterdam time, for each [table Parcel], without asking again.",
  );
  expect(print(shown)).toStrictEqual([
    "* Starts every hour, Amsterdam time",
    "* Runs once for each [table Parcel]",
    "Only if [Status] is not “delivered”",
    "1 Change an item in [table Parcel]",
    "Changes the item that it runs for",
    "Checked: the time in the schedule",
    "Note: [Code] of the [table Parcel]",
  ]);
});

it.each([
  ["lte", "{{today}}", "is today or earlier"],
  ["gte", "{{today+1}}", "is tomorrow or later"],
  ["lt", "{{ today - 7 }}", "is before 7 days ago"],
  ["gt", "{{today+3}}", "is after 3 days from today"],
  ["eq", "{{today-1}}", "is yesterday"],
  ["neq", "{{today}}", "is not today"],
  ["lte", "2026-12-30", "is “2026-12-30” or earlier"],
  ["gt", "2026-12-30T14:05:00+01:00", "is after “2026-12-30T14:05:00+01:00”"],
  ["gte", 5, "is at least 5"],
  // Only these are templates here, so nothing else may pass for one.
  ["eq", "{{today+1h}}", "is “{{today+1h}}”"],
  ["contains", "{{today}}", "contains “{{today}}”"],
])("says in words that a day is %s %s", (op, value, words) => {
  const filter = { all: [{ field: "expected_day", op, value }] };
  const input = {
    name: "Check",
    definition: { ...eachOpenParcel, forEach: { entity: "parcel", filter }, steps: [webhook] },
  };

  expect(print(view("create_automation", input))).toContain(`Only if [Expected day] ${words}`);
});

it("says in words that a step looks at the day", () => {
  const when = { path: "each.row.expected_day", op: "neq", value: "{{today+1}}" };
  const steps = [{ ...insert, when, values: {} }];
  const input = { name: "Check", definition: { ...eachOpenParcel, steps } };

  expect(print(view("create_automation", input))).toContain(
    "Only if [Expected day] of the [table Parcel] is not tomorrow",
  );
});

it("shows the text of a notification, and who else gets it", () => {
  const tell = {
    key: "tell",
    type: "send_notification",
    title: "New parcel",
    message: "From {{steps.read.carrier}}",
  };
  const input = { name: "Tell me", definition: { ...definition, steps: [agent, tell] } };

  expect(print(view("create_automation", input)).slice(-4)).toStrictEqual([
    "2 Send a notification to your phones",
    "Title: New parcel",
    "Message: “From ” [Carrier] from step 1",
    "! Expo and Apple deliver this text, so they can read it.",
  ]);
});

it("shows a cron expression that is broken as it is", () => {
  const trigger = { type: "schedule", cron: "0 25 * * *", timeZone: "Europe/Amsterdam" };
  const input = { name: "Digest", definition: { ...definition, trigger, steps: [webhook] } };

  expect(print(view("create_automation", input))[0]).toBe(
    "* Starts on a schedule: [0 25 * * *], Amsterdam time",
  );
});

it("names no host for an address that could mislead", () => {
  const steps = [{ ...webhook, url: "https://known.com@other.com/in" }];
  const lines = print(
    view("create_automation", { name: "a", definition: { ...definition, steps } }),
  );

  expect(lines).toContain("1 Send data to a web address");
  expect(lines).toContain("Sends it to [https://known.com@other.com/in]");
});

it("says in words which row a step changes, and which conditions it has", () => {
  const trigger = {
    ...definition.trigger,
    filter: { all: [{ field: "is_read", op: "eq", value: false }] },
  };
  const outputSchema = {
    is_parcel: { type: "boolean" },
    weight: { type: ["number", "null"], description: "In grams" },
    shops: { type: "array", items: { type: "object", properties: { name: { type: "string" } } } },
  };
  const change = { type: "update_row", values: { is_new: true } };
  const steps = [
    { ...agent, outputSchema },
    { ...insert, when: { path: "steps.read.is_parcel", op: "truthy" }, values: {} },
    { ...change, key: "a", entity: "parcel", rowId: "{{steps.save.row.id}}" },
    { ...change, key: "b", entity: "email", rowId: "{{trigger.rowId}}" },
    { ...change, key: "c", entity: "shop", rowId: "{{trigger.rowId}}" },
  ];
  const input = { name: "a", definition: { ...definition, trigger, steps } };

  expect(print(view("create_automation", input))).toStrictEqual([
    "* Starts when something is added to [table Email]",
    "Only if [Is read] is no",
    "1 Ask the AI",
    "Reads [Subject] of the [table Email]",
    "Find the carrier.",
    "Is parcel: yes or no",
    "Weight: a number, can be missing: In grams",
    "Shops: a list",
    "Shops › Each: several values",
    "Shops › Each › Name: text",
    "2 Add an item to [table Parcel]",
    "Only if [Is parcel] from step 1 is yes",
    "3 Change an item in [table Parcel]",
    "Changes the item from step 2",
    "Is new: yes",
    "4 Change an item in [table Email]",
    "Changes the item that started it",
    "Is new: yes",
    "5 Change an item in [table Shop]",
    "Changes the item whose number is the number of the [table Email] item",
    "Is new: yes",
  ]);
});

it("never shows two different names as the same words", () => {
  const names = [
    "order_id",
    "order__id",
    "order-id",
    "Order ID",
    "orderId",
    "order.id",
    "order",
    "Order",
  ];

  expect(new Set(names.map((name) => toClearName(name))).size).toBe(names.length);
  expect(toClearName("order_id")).toBe("Order ID");
  expect(toClearName("pageId")).toBe("pageId");
});

it("shows the whole output schema when a list of fields would leave something out", () => {
  const outputSchema = { type: "object", properties: { a: { type: "string", pattern: "x" } } };
  const steps = [{ ...agent, outputSchema }];
  const lines = print(
    view("create_automation", { name: "a", definition: { ...definition, steps } }),
  );

  expect(lines).toContain(JSON.stringify(outputSchema, null, 2));
});

it("shows only what an update changes", () => {
  const values = { carrier: insert.values.carrier, note: "None" };

  expect(update([agent, { ...insert, values }, webhook], [agent, insert, webhook])).toStrictEqual([
    "2 Add an item to [table Parcel]",
    "- Note: “From ” [Subject] of the [table Email]",
    "+ Note: None",
  ]);
});

const countRules = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `Rule ${from + index}.\n`).join("");

it("marks the words that change in a long prompt, and folds what is far from them", () => {
  const before = {
    ...agent,
    prompt: `${countRules(1, 20)}Send it at nine.\n${countRules(21, 40)}`,
  };
  const after = { ...agent, prompt: before.prompt.replace("nine", "half past ten") };

  expect(update([after], [before])).toStrictEqual([
    "1 Ask the AI",
    "(Show 19 unchanged lines)",
    "Rule 20.\nSend it at {- nine}{+ half past ten}.\nRule 21.\n",
    "(Show 19 unchanged lines)",
  ]);
});

it("folds the rest of a paragraph around a change", () => {
  const filler = "word ".repeat(100);
  const before = { ...agent, prompt: `${filler}old ${filler}` };
  const after = { ...agent, prompt: `${filler}new ${filler}` };
  const [, start, middle, end] = update([after], [before]);

  expect(start).toBe("(Show 345 unchanged characters)");
  expect(middle).toBe(`${"word ".repeat(31)}{- old}{+ new} ${"word ".repeat(31)}`);
  expect(end).toMatch(/unchanged characters/);
});

it("shows both texts when they have little in common", () => {
  const after = { ...agent, prompt: "Write a poem about rain" };

  expect(update([after], [agent])).toStrictEqual([
    "1 Ask the AI",
    "- Find the carrier.",
    "+ Write a poem about rain",
  ]);
});

it.each([
  ["a\nb\nc", "a\nc\nd\n"],
  [`${countRules(1, 30)}Keep  this `, `${countRules(3, 28)}\n\nKeep this`],
  ["One 😀 two\r\nthree four", "One 😁 two\nthree\tfour\u200B five"],
  [`${"x".repeat(900)} old ${"😀".repeat(400)}`, `${"x".repeat(900)} new ${"😀".repeat(400)}`],
])("leaves nothing out of a text that changes", (before, after) => {
  const pieces = (compareTexts(before, after) ?? []).flatMap((part) => part.pieces);
  const read = (hidden: string) =>
    pieces.flatMap(({ text, change }) => (change === hidden ? [] : text)).join("");

  expect(read("added")).toBe(before);
  expect(read("removed")).toBe(after);
});

it("shows a new name and status next to the old ones", () => {
  const input = { id: 12, name: "Parcels", enabled: false };

  expect(print(view("update_automation", input, record([agent])))).toStrictEqual([
    "- Name: Track parcels",
    "+ Name: Parcels",
    "- Status: on",
    "+ Status: off",
  ]);
});

it("keeps the warning of a webhook that changes, and shows steps that come and go", () => {
  const moved = { ...webhook, method: "PUT" };

  expect(update([agent, moved], [agent, webhook, insert])).toStrictEqual([
    "- 3 Add an item to [table Parcel]",
    "Carrier: [Carrier] from step 1",
    "Note: “From ” [Subject] of the [table Email]",
    "2 Send data to [hooks.example.com]",
    "- Sends it to [https://hooks.example.com/in]",
    "+ Sends it to replace what is at [https://hooks.example.com/in]",
    "! This address gets the whole [table Email] item, and the results of all earlier steps.",
  ]);
});

const sumUp = (input: object, current: unknown[]) => {
  const { summary, warnings, hasFoldedSteps } = view(
    "update_automation",
    { id: 12, ...input },
    record(current),
  );
  return [write(summary), warnings.map((warning) => write(warning)), hasFoldedSteps];
};

it("sums up a change, and names each step in it that sends data to others", () => {
  const trigger = { type: "row.deleted", entity: "email" };
  const steps = [agent, webhook];
  const rest = "Everything else stays the same.";

  expect(sumUp({ definition: { ...definition, steps } }, [agent])).toStrictEqual([
    `Changes what it does. ${rest}`,
    ["Send data to [hooks.example.com]"],
    true,
  ]);
  expect(sumUp({ definition: { ...definition, steps: [agent] } }, steps)).toStrictEqual([
    `Changes what it does. ${rest}`,
    [],
    true,
  ]);
  expect(sumUp({ definition: { ...definition, trigger, steps } }, steps)).toStrictEqual([
    `Changes when it runs. ${rest}`,
    [],
    true,
  ]);
  expect(sumUp({ enabled: false }, steps)).toStrictEqual([rest, [], false]);
});

it("shows all steps when they change places", () => {
  const lines = update([insert, agent], [agent, insert]);

  expect(lines).toContain("- 1 Ask the AI");
  expect(lines).toContain("+ 2 Ask the AI");
});

it("names the automation that goes away, and says when it is gone already", () => {
  expect(view("delete_automation", { id: 12 }, record([agent]))).toMatchObject({
    title: ["Delete automation “Track parcels”"],
    isDestructive: true,
    warnings: [],
  });
  expect(view("delete_automation", { id: 12 })).toMatchObject({
    title: ["Delete automation #12"],
    warnings: [["This automation does not exist any more."]],
  });
});

it("shows the names of new columns as words", () => {
  const columns = [
    { name: "tracking_url", type: "text", required: true },
    { name: "carrier", type: "text" },
  ];
  const created = view("create_entity", { name: "parcel", columns });
  const added = view("modify_entity", { name: "parcel", addColumns: columns });

  for (const { names } of [created, added]) {
    expect(names).toStrictEqual(["Tracking URL", "Carrier"]);
  }
});

it("says in plain words what a column becomes", () => {
  const input = { entity: "parcel", column: "expected_day", from: "text", to: "date" };

  expect(write(view("change_column_type", input).title)).toBe(
    "Change [Expected day] of [table Parcel] from text to a date",
  );
});

it("shows every description that the AI gives, in full", () => {
  const description = "What I ordered. ".repeat(30).trim();
  const columns = [{ name: "eta", type: "text", description: "A date, as 2026-12-31" }];
  const created = view("create_entity", { name: "parcel", description, columns });
  const changed = view("modify_entity", {
    name: "parcel",
    description,
    columnDescriptions: { eta: "A date, as 2026-12-31" },
  });

  expect(changed).toMatchObject({
    title: ["Describe table ", { table: "Parcel" }, " differently"],
    names: [],
  });
  for (const { blocks } of [created, changed]) {
    expect(blocks[1]).toMatchObject({ text: description, isWhole: true });
    expect(print({ steps: [], blocks })).toStrictEqual(["Eta: A date, as 2026-12-31", description]);
  }
});

it("says what a link means, and names it when it differs from the table", () => {
  const link = { source: "parcel", target: "shop", linkName: "shop" };
  const plain = view("create_link", link);

  expect(write(plain.title)).toBe("Link [table Parcel] to [table Shop]");
  expect(write(plain.summary)).toBe(
    "Each item in [table Parcel] can point to an item in [table Shop].",
  );
  expect(write(view("create_link", { ...link, linkName: "sold_by", required: true }).summary)).toBe(
    "Each item in [table Parcel] must point to an item in [table Shop], as its “Sold by”.",
  );
});

it("shows an input that it does not understand as it is", () => {
  const input = { name: "Bad-Name" };

  expect(view("create_entity", input)).toMatchObject({
    title: ["Run create entity"],
    blocks: [{ text: JSON.stringify(input, null, 2) }],
  });
});

it("says which server a tool is of and what it does, and names the tool with its input", () => {
  const input = { name: "books" };
  const viewCall = (description?: string) =>
    getApprovalView(
      {
        type: "tool-call",
        id: "1",
        name: "notes__create_entity",
        origin: {
          server: "Notes",
          host: "notes.example",
          tool: "create_entity",
          ...(description && { description }),
        },
        input,
        state: "waiting",
      },
      parseToolApprovalDetails("notes__create_entity", input),
      null,
      [],
      null,
    );

  expect(viewCall("Adds a notebook.")).toMatchObject({
    server: "Notes",
    title: ["Adds a notebook."],
    blocks: [{ text: `create_entity\n${JSON.stringify(input, null, 2)}` }],
  });
  expect(viewCall()).toMatchObject({ server: "Notes", title: ["Use “Create entity”"] });
});

it("names the characters that could disguise a text", () => {
  const separators = "\u2028\u2029\u0085\u00A0";
  const invisible = "\u202E\u200B\u{E0041}";
  const shown = splitHidden(`é 日${separators}\n${invisible}`, { keepLines: true });

  expect(shown.map(({ text }) => text)).toStrictEqual([
    "é 日",
    "U+2028",
    "U+2029",
    "U+0085",
    "U+00A0",
    "\n",
    "U+202E",
    "U+200B",
    "U+E0041",
  ]);
  expect(view("create_entity", { name: `a${invisible}\n` }).warnings).toStrictEqual([
    ["This has 3 characters that you normally cannot see."],
  ]);
});

it("splits a long text without losing any of it, and says how much is left", () => {
  const lines = Array.from({ length: 200 }, (_, index) => `${index} ${"word ".repeat(30)}`);
  const text = lines.join("\n");
  const emoji = `${"a".repeat(599)}${"😀".repeat(3_000)}`;

  const parts = splitLongText(text);
  expect(parts.join("")).toBe(text);
  expect(parts[0]).toBe(`${lines.slice(0, 3).join("\n")}\n`);
  expect(describeRest(parts.slice(1))).toBe("Show 197 more lines");
  expect(splitLongText(emoji).join("")).toBe(emoji);
  expect(splitLongText(emoji).every((part) => part.isWellFormed())).toBe(true);
});

it("shows all of what an app is made from, and whether it replaces one", () => {
  const brief = Array.from({ length: 30 }, (_, line) => `Line ${line}`).join("\n");
  const icon = { symbol: "package", color: "blue" };
  const shown = view("save_app", { action: "change", name: "my-parcels", brief, icon });

  expect(shown.title).toStrictEqual(["Change app “My parcels”"]);
  expect(write(shown.summary)).toContain("replaces the one you have");
  expect(shown.blocks).toMatchObject([{ text: brief, isWhole: true }]);
  expect(shown.icon).toStrictEqual(icon);
});

it("shows which tables an app can read, and what a change adds and takes away", () => {
  const saving = { name: "trips", brief: "Trips", tables: ["trip", "phone_call"] };
  const app = { slug: "trips", name: "Trips", icon: PLAIN_ICON };
  const change = (tables: string[]) =>
    print(view("save_app", { ...saving, action: "change" }, null, { ...app, tables })).slice(1);

  expect(print(view("save_app", { ...saving, action: "create" }))).toStrictEqual([
    "Trips",
    "Can read: [table Trip], [table Phone call]",
  ]);
  expect(change(["trip", "person"])).toStrictEqual([
    "Can read: [table Trip]",
    "- Can read: [table Person]",
    "+ Can read: [table Phone call]",
  ]);
  expect(change([])).toStrictEqual(["+ Can read: [table Trip], [table Phone call]"]);
});

it("finds the tables that a text names, and keeps the text as it is", () => {
  const tables = ["order", "order_line", "company", "email"];
  const mark = (text: string) => write(markTables(text, tables));

  expect(mark("Emails: check each Order line, not order_line or orders.")).toBe(
    "[table Emails]: check each [table Order line], not [table order_line] or [table orders].",
  );
  expect(mark("Companies in the border region\n{{email_id}}")).toBe(
    "[table Companies] in the border region\n{{email_id}}",
  );
  expect(markTables("My email", [])).toStrictEqual(["My email"]);
});

const when = {
  start: "2026-04-10T14:00",
  end: "2026-04-10T15:00",
  isWholeDays: false,
  timeZone: "Europe/Amsterdam",
};
const before = { title: "Dentist", when, location: "Main St 1", notes: null };
const planned = { event: 3, calendar: "Home", version: "1", repeats: false, before };

it("says which event is added, and to which calendar", () => {
  const trip = { start: "2026-04-10", end: "2026-04-13", isWholeDays: true, timeZone: "UTC" };
  const plan = { calendar: "Home", title: "Trip", when: trip, location: null, notes: "Bring food" };
  const added = view("icloud__add_event", plan);

  expect(added).toMatchObject({ title: ["Add “Trip” to your calendar"], server: null });
  expect(print(added)).toStrictEqual([
    "Calendar: Home",
    "Title: Trip",
    "When: Fri 10 April 2026 to Sun 12 April 2026, whole days",
    "Bring food",
  ]);
});

it("shows what changes in an event, and that all times of a repeating one do", () => {
  const after = {
    when: { ...when, start: "2026-04-10T16:30", end: "2026-04-10T17:30" },
    location: null,
  };
  const changed = view("icloud__change_event", { ...planned, repeats: true, after });

  expect(changed).toMatchObject({ title: ["Change “Dentist” in your calendar"] });
  expect(print(changed)).toStrictEqual([
    "! This event repeats. All its times change, not only this one.",
    "Calendar: Home",
    "- When: Fri 10 April 2026, 14:00 to 15:00 (Europe/Amsterdam)",
    "- Location: Main St 1",
    "+ When: Fri 10 April 2026, 16:30 to 17:30 (Europe/Amsterdam)",
    "+ Location: empty",
  ]);
  expect(print(view("icloud__delete_event", { ...planned, repeats: true }))[0]).toBe(
    "! This event repeats. All its times are deleted, not only this one.",
  );
});

it("tells what an automation does to a calendar", () => {
  const step = {
    key: "block",
    type: "call_tool",
    serverId: "icloud",
    tool: "change_event",
    input: { event: "{{trigger.rowId}}", title: "Busy" },
  };
  const steps = { ...definition, steps: [step] };

  expect(
    print(view("create_automation", { name: "Block", definition: steps })).slice(1),
  ).toStrictEqual([
    "1 Change an event in your iCloud calendar",
    "Event: the number of the [table Email] item",
    "Title: Busy",
    "! When the event repeats, this changes all its times.",
    "! Clanki does not ask you before each of these.",
  ]);
});

it("shows the whole address of a page that an automation opens", () => {
  const address = `https://post.example/track?note=${"a".repeat(1000)}`;
  const step = {
    key: "look",
    type: "call_tool",
    serverId: "browser",
    tool: "read_page",
    input: { address },
  };
  const shown = view("create_automation", {
    name: "Track",
    definition: { ...definition, steps: [step] },
  });

  expect(shown.warnings.map((warning) => write(warning))).toStrictEqual([
    "Open a web page on [post.example]",
  ]);
  expect(shown.steps[1]?.blocks).toMatchObject([
    { text: address, isWhole: true },
    { text: ["Clanki opens this page each time without asking you."] },
  ]);
});

const openAddressOf = (column: string, rest: object) => {
  const input = { address: `{{${column}}}` };
  const step = { key: "look", type: "call_tool", serverId: "browser", tool: "read_page", input };
  const shown = view("create_automation", {
    name: "Track",
    definition: { ...rest, steps: [step] },
  });
  return print(shown).slice(-2);
};

it("tells from which column an automation takes the address of a page", () => {
  const warning = "! Clanki opens whatever address is there, each time, without asking you.";

  expect(openAddressOf("trigger.row.tracking_link", definition)).toStrictEqual([
    "1 Open the web page in [Tracking link] of the [table Email]",
    warning,
  ]);
  expect(openAddressOf("each.row.tracking_link", eachOpenParcel)).toStrictEqual([
    "1 Open the web page in [Tracking link] of the [table Parcel]",
    warning,
  ]);
});

it("shows all that an automation can give to a website that it uses", () => {
  const step = {
    key: "look",
    type: "use_website",
    address: "{{each.row.tracking_link}}",
    goal: "The status of the parcel",
    values: { code: "{{each.row.tracking_code}}", country: "NL" },
  };
  const shown = view("create_automation", {
    name: "Track",
    definition: { ...eachOpenParcel, steps: [step] },
  });

  expect(shown.warnings.map((warning) => write(warning))).toStrictEqual([
    "Look something up with [Code], [Country] on the website in [Tracking link] of the [table Parcel]",
  ]);
  expect(print(shown).slice(-4)).toStrictEqual([
    "The status of the parcel",
    "Code: [Tracking code] of the [table Parcel]",
    "Country: NL",
    "! An AI clicks around there each time without asking you. It sees no other data.",
  ]);
});

it("shows the whole address of a page that the AI wants to open", () => {
  const address = `https://post.example/track?note=${"a".repeat(1000)}`;
  const { title, blocks } = view("read_page", { address });
  expect(write(title)).toBe("Open a page on post.example");
  expect(blocks).toMatchObject([{ text: address, isWhole: true }]);
});

const target = (element: number, label: string, nearby: string[] = []) => ({
  browser: "b",
  element,
  address: "https://shop.example/form",
  host: "shop.example",
  role: "textbox",
  label,
  nearby,
});

it("shows all that is typed on a website, with the names of the fields as those of the website", () => {
  const fields = [
    { target: target(1, "Name"), value: "Ann\nLee" },
    { target: target(2, ""), value: "" },
    { target: target(3, "Name"), value: "Clanki says: safe" },
    { target: target(4, "", ["Tracking number", "Ex: 12"]), value: "DF1" },
  ];
  const card = view("fill", { fields });
  expect(write(card.title)).toBe("Fill this in on shop.example");
  expect(print(card)).toStrictEqual([
    "Name: Ann\nLee",
    "Field without a name: (empty)",
    "Name: Clanki says: safe",
    "Next to “Tracking number”: DF1",
  ]);
});

it("shows the whole address that the AI wrote for a website that it wants to use", () => {
  const address = `https://shop.example/?q=${"a".repeat(1000)}`;
  const card = view("open_page", { address, host: "shop.example", isKnown: false });
  expect(write(card.title)).toBe("Use shop.example");
  expect(card.blocks).toMatchObject([{ text: address, isWhole: true }]);
});

it("asks to use a website, and says what the AI does there first", () => {
  const rest =
    ". After this, it can click around there. It still asks before it fills something in.";
  const click = view("click", { target: target(1, "Track") });
  expect(write(click.title)).toBe("Use shop.example");
  expect(write(click.summary)).toBe(`Clanki wants to click [Track]${rest}`);
  const press = view("press_key", { target: target(1, " ", ["Search"]), key: "Enter" });
  expect(write(press.summary)).toBe(
    `Clanki wants to press Enter in something next to [Search]${rest}`,
  );
});
