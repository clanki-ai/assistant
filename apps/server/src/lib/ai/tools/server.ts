import { type AgentTool, ToolFailed } from "@clanki/providers";
import * as Effect from "effect/Effect";

import {
  createAutomation,
  deleteAutomation,
  listAutomations,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations/registry";
import type { AppError } from "@clanki/contracts/errors";
import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";
import { createEntity, listEntities, updateEntity } from "@clanki/ontology/entities";
import { createLink, listLinks } from "@clanki/ontology/links";
import { deleteRow, insertRows, listRows, updateRow } from "@clanki/ontology/rows";
import {
  createEntitySchema,
  createLinkSchema,
  deleteRowSchema,
  insertRowsSchema,
  listRowsSchema,
  updateEntitySchema,
  updateRowSchema,
} from "@clanki/contracts/ontology/types";
import { jsonRecordSchema } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { Db } from "@clanki/db/service";
import { RowSource } from "@clanki/ontology/write-context";

import { runAgentTool } from "./run.ts";

/** Vendors take nothing but an object. */
const noInputSchema = toToolInput(jsonRecordSchema);

function defineTool<Input>(definition: {
  name: string;
  description: string;
  inputSchema: ReturnType<typeof toToolInput<Input>>;
  needsApproval?: true;
  run: (input: Input) => Effect.Effect<unknown, AppError, Db>;
}) {
  const { run, needsApproval = false, ...tool } = definition;
  return {
    ...tool,
    needsApproval,
    execute: Effect.fnUntraced(function* (input: unknown) {
      // The check can pause. A promise that is not awaited has no `issues`, so it would allow all.
      const result = tool.inputSchema["~standard"].validate(input);
      const parsed = result instanceof Promise ? yield* Effect.promise(() => result) : result;
      if (parsed.issues) {
        return yield* Effect.fail(
          new ToolFailed(`${tool.name} got input that does not match its schema`),
        );
      }
      return yield* runAgentTool(run(parsed.value));
    }),
  };
}

export const createAgentTools = Effect.fnUntraced(function* (userId: string) {
  const db = yield* Db;
  return defineTools(userId).map((tool): AgentTool => ({
    ...tool,
    execute: (input) => Effect.provideService(tool.execute(input), Db, db),
  }));
});

function defineTools(userId: string) {
  const writeRows = <A, E>(write: Effect.Effect<A, E, Db>) =>
    Effect.provideService(write, RowSource, { type: "chat", userId });

  return [
    defineTool({
      name: "list_entities",
      description:
        "List all entities (dynamic SQLite tables) registered in the schema, including each table's column definitions.",
      inputSchema: noInputSchema,
      run: () => listEntities(),
    }),
    defineTool({
      name: "create_entity",
      description:
        "Create a new entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean.",
      inputSchema: toToolInput(createEntitySchema),
      needsApproval: true,
      run: (input) => createEntity(input),
    }),
    defineTool({
      name: "modify_entity",
      description:
        "Add columns to an existing entity. Only adding optional columns is supported; renaming entities/columns, removing columns, and changing column types are rejected. Required columns cannot be added when the table already has rows.",
      inputSchema: toToolInput(updateEntitySchema),
      needsApproval: true,
      run: (input) => updateEntity(input),
    }),
    defineTool({
      name: "list_links",
      description: "List all links (foreign-key relationships between entities).",
      inputSchema: noInputSchema,
      run: () => listLinks,
    }),
    defineTool({
      name: "create_link",
      description:
        "Create a link from a source entity to a target entity by adding a foreign-key column on the source table. Source and target must be different existing entities.",
      inputSchema: toToolInput(createLinkSchema),
      needsApproval: true,
      run: (input) => createLink(input),
    }),
    defineTool({
      name: "insert_rows",
      description:
        "Insert one or more rows into an existing entity table (up to 100 rows). Each row must provide values for required columns and valid foreign-key ids for link columns.",
      inputSchema: toToolInput(insertRowsSchema),
      run: ({ entity, rows }) => writeRows(insertRows(entity, rows)),
    }),
    defineTool({
      name: "list_rows",
      description:
        "Read rows from an existing entity table. Supports optional equality filters, sorting by a column, and a result limit (default 100, max 1000).",
      inputSchema: toToolInput(listRowsSchema),
      run: ({ entity, ...options }) => listRows(entity, options),
    }),
    defineTool({
      name: "update_row",
      description:
        "Update an existing row in a user-managed entity table by id. Provide only the columns to change; at least one value is required. Cannot modify integration-managed tables (e.g. email, person). Foreign-key link columns must reference existing target rows.",
      inputSchema: toToolInput(updateRowSchema),
      run: ({ entity, rowId, values }) => writeRows(updateRow(entity, rowId, values)),
    }),
    defineTool({
      name: "delete_row",
      description:
        "Delete an existing row from a user-managed entity table by id. Cannot modify integration-managed tables (e.g. email, person). Fails if other rows still reference this row through link columns.",
      inputSchema: toToolInput(deleteRowSchema),
      run: ({ entity, rowId }) => writeRows(deleteRow(entity, rowId)),
    }),
    defineTool({
      name: "list_automations",
      description: "List the names of all automations owned by the signed-in user.",
      inputSchema: noInputSchema,
      run: () =>
        Effect.map(listAutomations(userId), (automations) =>
          automations.map(({ id, name }) => ({ id, name })),
        ),
    }),
    defineTool({
      name: "get_automation",
      description:
        "Get the full definition of an automation by id, including trigger, steps, enabled state, and metadata.",
      inputSchema: toToolInput(automationIdSchema),
      run: ({ id }) => requireAutomation(id, userId),
    }),
    defineTool({
      name: "create_automation",
      description: `Create an automation that runs when entity rows change, or on a schedule.

Trigger types: row.created, row.updated, row.deleted on a specific entity. Optional filter.all clauses use field/op/value (eq, neq, contains, starts_with, ends_with, gt, gte, lt, lte, is_null, is_not_null).

For a schedule, use trigger { "type": "schedule", "cron": "0 8 * * 1-5", "timeZone": "Europe/Amsterdam" }. The cron expression has 5 fields: minute, hour, day of the month, month, day of the week. The server is in the time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}; use that unless the user says otherwise. Steps can use {{trigger.scheduledAt}} and {{trigger.previousAt}} (null on the first run), which are ISO times in UTC. There is no trigger.row. After the server was off or asleep, the automation runs once, not once for each time it missed.

Step types (each needs a unique lowercase key):
- run_agent: LLM step with prompt; requires outputSchema. Leave out tools, which do not work yet. Use context to inject the user's data into the prompt (path-based values from trigger/steps, or entity_row lookups). Example context: [{ "source": "path", "path": "trigger.row", "fields": ["subject", "body_text"] }, { "source": "entity_row", "entity": "person", "rowId": "{{trigger.row.sender_id}}", "fields": ["name", "email"] }].
- insert_row / update_row / upsert_row: write to user-managed entities only (not email or person). Values support templates like {{trigger.rowId}}, {{trigger.row.subject}}, {{steps.classify.tracking_code}}.
- webhook: POST/PUT/PATCH to a URL.

Definition shape: { version: 1, trigger: { type, entity, filter? } or { type: "schedule", cron, timeZone }, steps: [...] }.`,
      inputSchema: toToolInput(createAutomationSchema),
      needsApproval: true,
      run: (input) => createAutomation(userId, input),
    }),
    defineTool({
      name: "update_automation",
      description:
        "Update an existing automation by id. Provide only the fields to change: name, description, enabled, and/or definition (trigger + steps).",
      inputSchema: toToolInput(updateAutomationToolSchema),
      needsApproval: true,
      run: ({ id, ...updates }) => updateAutomation(id, userId, updates),
    }),
    defineTool({
      name: "delete_automation",
      description: "Permanently delete an automation by id.",
      inputSchema: toToolInput(automationIdSchema),
      needsApproval: true,
      run: ({ id }) => Effect.as(deleteAutomation(id, userId), { id, deleted: true }),
    }),
  ];
}
