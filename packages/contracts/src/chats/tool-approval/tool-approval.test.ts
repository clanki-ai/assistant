import { expect, it } from "vite-plus/test";

import type { AutomationRecord } from "../../automations/types.ts";

import { summarizeTrigger } from "./automation.ts";
import { parseToolApprovalDetails } from "./parse.ts";
import { describeRest, splitHidden, splitLongText } from "./text.ts";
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

function view(name: string, input: unknown, current: AutomationRecord | null = null) {
  const call = { type: "tool-call", id: "1", name, input, state: "waiting" } as const;
  return getApprovalView(call, parseToolApprovalDetails(name, input), current, [notes]);
}

const write = (text: Inline) =>
  text.map((piece) => (typeof piece === "string" ? piece : `[${piece.code}]`)).join("");

const signs = { added: "+ ", removed: "- " };

const printBlock = (block: ApprovalView["blocks"][number]) => {
  switch (block.type) {
    case "warning":
      return [`! ${block.text}`];
    case "values":
      return block.values.map(
        ({ name, value, change }) => `${change ? signs[change] : ""}${name}: ${write(value)}`,
      );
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
    "* When a new [email] is added",
    "1 Ask the AI",
    "Reads [subject] of the email",
    "Find the carrier.",
    "carrier: string",
    "2 Add a row to [parcel]",
    "carrier: [carrier] from step 1",
    "note: “From ” + [subject] of the email",
    "3 Send data to [hooks.example.com]",
    "POST [https://hooks.example.com/in]",
    "! This address gets the whole email, and the results of all earlier steps.",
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
    "1 Use [create_note] from [Notes]",
    "Sends this to [notes.example]",
    "note.title: [subject] of the email",
    "note.tags.0: “mail”",
    "note.tags.1: 1",
    "! Clanki does not ask you before each of these calls.",
    "2 Use [create_note] from a server that is not connected",
    "Sends this",
    "! Clanki does not ask you before each of these calls.",
  ]);
});

it("tells when a scheduled automation runs, and what it sends", () => {
  const trigger = { type: "schedule", cron: "0 8 * * 1-5", timeZone: "Europe/Amsterdam" };
  const add = { ...insert, values: { since: "{{trigger.previousAt}}" } };
  const input = { name: "Digest", definition: { ...definition, trigger, steps: [webhook, add] } };

  expect(print(view("create_automation", input))).toStrictEqual([
    "* On a schedule: At 08:00, Monday through Friday, in [Europe/Amsterdam]",
    "1 Send data to [hooks.example.com]",
    "POST [https://hooks.example.com/in]",
    "! This address gets the times of the schedule.",
    "2 Add a row to [parcel]",
    "since: the time of the previous run",
  ]);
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
    "Title: “New parcel”",
    "Message: “From ” + [carrier] from step 1",
    "! Expo and Apple deliver this text, so they can read it.",
  ]);
});

it("sums up what starts an automation in one line", () => {
  expect(summarizeTrigger({ type: "row.created", entity: "email" })).toBe(
    "When a new email is added",
  );
  expect(summarizeTrigger({ type: "schedule", cron: "0 8 * * *", timeZone: "Europe/Berlin" })).toBe(
    "On a schedule: At 08:00, in Europe/Berlin",
  );
});

it("shows a cron expression that is broken as it is", () => {
  const trigger = { type: "schedule", cron: "0 25 * * *", timeZone: "Europe/Amsterdam" };
  const input = { name: "Digest", definition: { ...definition, trigger, steps: [webhook] } };

  expect(print(view("create_automation", input))[0]).toBe(
    "* On a schedule: [0 25 * * *], in [Europe/Amsterdam]",
  );
});

it("names no host for an address that could mislead", () => {
  const steps = [{ ...webhook, url: "https://known.com@other.com/in" }];
  const lines = print(
    view("create_automation", { name: "a", definition: { ...definition, steps } }),
  );

  expect(lines).toContain("1 Send data to a web address");
  expect(lines).toContain("POST [https://known.com@other.com/in]");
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
    "2 Add a row to [parcel]",
    "- note: “From ” + [subject] of the email",
    "+ note: “None”",
  ]);
});

it("shows a new name and status next to the old ones", () => {
  const input = { id: 12, name: "Parcels", enabled: false };

  expect(print(view("update_automation", input, record([agent])))).toStrictEqual([
    "- Name: “Track parcels”",
    "+ Name: “Parcels”",
    "- Status: on",
    "+ Status: off",
  ]);
});

it("keeps the warning of a webhook that changes, and shows steps that come and go", () => {
  const moved = { ...webhook, method: "PUT" };

  expect(update([agent, moved], [agent, webhook, insert])).toStrictEqual([
    "- 3 Add a row to [parcel]",
    "carrier: [carrier] from step 1",
    "note: “From ” + [subject] of the email",
    "2 Send data to [hooks.example.com]",
    "- POST [https://hooks.example.com/in]",
    "+ PUT [https://hooks.example.com/in]",
    "! This address gets the whole email, and the results of all earlier steps.",
  ]);
});

it("shows all steps when they change places", () => {
  const lines = update([insert, agent], [agent, insert]);

  expect(lines).toContain("- 1 Ask the AI");
  expect(lines).toContain("+ 2 Ask the AI");
});

it("names the automation that goes away, and says when it is gone already", () => {
  expect(view("delete_automation", { id: 12 }, record([agent]))).toMatchObject({
    title: "Delete automation “Track parcels”",
    isDestructive: true,
    warnings: [],
  });
  expect(view("delete_automation", { id: 12 })).toMatchObject({
    title: "Delete automation #12",
    warnings: ["This automation does not exist any more."],
  });
});

it("shows the names of new columns as words, and keeps the exact ones in the details", () => {
  const columns = [
    { name: "tracking_url", type: "text", required: true },
    { name: "carrier", type: "text" },
  ];
  const created = view("create_entity", { name: "parcel", columns });
  const added = view("modify_entity", { name: "parcel", addColumns: columns });

  expect(created).toMatchObject({ title: "Create table “Parcel”", approveLabel: "Create" });
  expect(added).toMatchObject({ title: "Add to table “Parcel”", approveLabel: "Add" });
  for (const { names, technical } of [created, added]) {
    expect(names).toStrictEqual(["Tracking URL", "Carrier"]);
    expect(print({ steps: [], blocks: technical })).toStrictEqual([
      "tracking_url: text, required",
      "carrier: text, optional",
    ]);
  }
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

  expect(changed).toMatchObject({ title: "Describe table “Parcel” differently", names: [] });
  for (const { blocks } of [created, changed]) {
    expect(blocks[1]).toMatchObject({ text: description, isWhole: true });
    expect(print({ steps: [], blocks })).toStrictEqual([
      "Eta: “A date, as 2026-12-31”",
      description,
    ]);
  }
});

it("says what a link means, and names it when it differs from the table", () => {
  const link = { source: "parcel", target: "shop", linkName: "shop" };
  const plain = view("create_link", link);

  expect(plain.title).toBe("Link “Parcel” to “Shop”");
  expect(write(plain.summary)).toBe("Each row in “Parcel” can point to a row in “Shop”.");
  expect(print({ steps: [], blocks: plain.technical })).toStrictEqual([
    "shop_id: id of [shop], optional",
  ]);
  expect(write(view("create_link", { ...link, linkName: "sold_by", required: true }).summary)).toBe(
    "Each row in “Parcel” must point to a row in “Shop”, as its “Sold by”.",
  );
});

it("shows an input that it does not understand as it is", () => {
  const input = { name: "Bad-Name" };

  expect(view("create_entity", input)).toMatchObject({
    title: "Run create entity",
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
    );

  expect(viewCall("Adds a notebook.")).toMatchObject({
    server: "Notes",
    title: "Adds a notebook.",
    blocks: [{ text: `create_entity\n${JSON.stringify(input, null, 2)}` }],
  });
  expect(viewCall()).toMatchObject({ server: "Notes", title: "Use “create_entity”" });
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
    "This has 3 characters that you normally cannot see.",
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
  const shown = view("save_app", { action: "change", name: "my-parcels", brief });

  expect(shown.title).toBe("Change app “My parcels”");
  expect(write(shown.summary)).toContain("replaces the one you have");
  expect(shown.blocks).toMatchObject([{ text: brief, isWhole: true }]);
});
