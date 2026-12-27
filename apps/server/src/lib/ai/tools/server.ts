import type { AgentTool } from "@clanki/providers";
import * as Effect from "effect/Effect";

import {
  createAutomation,
  deleteAutomation,
  listAutomations,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations/registry";
import {
  automationIdSchema,
  createAutomationToolSchema,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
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
import { deleteAppSchema, saveAppSchema } from "@clanki/contracts/apps/types";
import { OFFER_SERVER_TOOL, offerServerSchema } from "@clanki/contracts/integrations/mcp";
import { jsonRecordSchema } from "@clanki/contracts/parse";
import { removeNoteSchema, saveNoteSchema } from "@clanki/contracts/notes/types";
import { toToolInput } from "@clanki/contracts/tool-input";
import type { Db } from "@clanki/db/service";
import type { McpServers } from "@clanki/mcp/servers";
import type { McpSettings } from "@clanki/mcp/settings";
import { RowSource } from "@clanki/ontology/write-context";
import { deleteApp, describeApps } from "#/lib/apps.ts";
import { type KnownNotes, removeNote, saveNote } from "#/lib/notes.ts";

import {
  connectedToolNameSchema,
  createConnectedTools,
  describeConnectedTool,
  describeServers,
  offerServer,
} from "./connected.ts";
import { saveApp } from "../app-writer.ts";
import { defineTool } from "./define.ts";

/** Vendors take nothing but an object. */
const noInputSchema = toToolInput(jsonRecordSchema);

export const createAgentTools = Effect.fnUntraced(function* (
  userId: string,
  modelChoice: ModelChoice,
  known: KnownNotes,
) {
  const services = yield* Effect.context<Db | McpServers | McpSettings>();
  const tools = [
    ...createOwnTools(userId, modelChoice, known),
    ...(yield* createConnectedTools(userId)),
  ];
  return tools.map((tool): AgentTool => ({
    ...tool,
    execute: (input, turnEnd) => Effect.provideContext(tool.execute(input, turnEnd), services),
  }));
});

/** @internal Exported for its tests. */
export function createOwnTools(userId: string, modelChoice: ModelChoice, known: KnownNotes) {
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
      name: "get_connected_tool",
      description:
        "Get what a call_tool step of an automation needs to call a tool of a connected server: serverId, tool, and the JSON Schemas of its input and output (null when the server does not say). Does not call the tool.",
      inputSchema: toToolInput(connectedToolNameSchema),
      run: ({ name }) => describeConnectedTool(userId, name),
    }),
    defineTool({
      name: "list_servers",
      description:
        "List the servers of others whose tools you can use: the connected ones, with their status (expired: the user has to sign in again, error: it did not work the last time), and the ones that Clanki knows and the user can connect.",
      inputSchema: noInputSchema,
      run: () => describeServers(userId),
    }),
    defineTool({
      name: OFFER_SERVER_TOOL,
      description:
        "Show the user a card in this chat to connect a server, or to sign in to it again. This connects nothing: only the user can do that, in the card, which then has a button to go on. You get the tools of the server with their next message, so end your answer after this.",
      inputSchema: toToolInput(offerServerSchema),
      run: ({ server }) => offerServer(userId, server),
    }),
    defineTool({
      name: "create_automation",
      description: `Create an automation that runs when entity rows change, or on a schedule.

Trigger types: row.created, row.updated, row.deleted on a specific entity. Optional filter.all clauses use field/op/value (eq, neq, contains, starts_with, ends_with, gt, gte, lt, lte, is_null, is_not_null).

For a schedule, use trigger { "type": "schedule", "cron": "0 8 * * 1-5", "timeZone": "Europe/Amsterdam" }. The cron expression has 5 fields: minute, hour, day of the month, month, day of the week. The server is in the time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}; use that unless the user says otherwise. Steps can use {{trigger.scheduledAt}} and {{trigger.previousAt}} (null on the first run), which are ISO times in UTC. There is no trigger.row. After the server was off or asleep, the automation runs once, not once for each time it missed.

Step types (each needs a unique lowercase key):
- run_agent: LLM step with prompt; requires outputSchema. It uses the model of this chat, and only the user can pick another, on the page of the automation. Leave out tools, which do not work yet. Use context to inject the user's data into the prompt (path-based values from trigger/steps, or entity_row lookups). Example context: [{ "source": "path", "path": "trigger.row", "fields": ["subject", "body_text"] }, { "source": "entity_row", "entity": "person", "rowId": "{{trigger.row.sender_id}}", "fields": ["name", "email"] }].
- insert_row / update_row / upsert_row: write to user-managed entities only (not email or person). Values support templates like {{trigger.rowId}}, {{trigger.row.subject}}, {{steps.classify.tracking_code}}.
- webhook: POST/PUT/PATCH to a URL.
- send_notification: notifies the user on their phones, with a message and an optional title. Both support the same templates as values. Keep them short, and put in only what the user needs, because Expo and Apple deliver the text. Only phones with the Clanki app get it, after the user turned on "Notify this phone" in the settings of the app: tell them so. Steps after it can use {{steps.<key>.phones}}, the number of phones.
- call_tool: call a tool of a connected server directly, without an LLM: { "key": "notify", "type": "call_tool", "serverId": "…", "tool": "send_message", "input": { "text": "New parcel: {{trigger.row.carrier}}" } }. Call get_connected_tool first for serverId, tool and the schemas. input must match the input schema; templates work at any depth, and a value that is only a template keeps its type, and is left out when it is empty. Later steps can use {{steps.notify.output.field}} (the structured answer, or the JSON in its text; items of a list as {{steps.notify.output.items.0.id}}) and {{steps.notify.text}}. When the tool has no output schema, nobody knows the fields, so use run_agent on steps.notify.text, or fields you have seen in an answer.

Definition shape: { version: 1, trigger: { type, entity, filter? } or { type: "schedule", cron, timeZone }, steps: [...] }.`,
      inputSchema: toToolInput(createAutomationToolSchema),
      needsApproval: true,
      run: (input) => createAutomation(userId, { ...input, modelChoice }),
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
    defineTool({
      name: "list_apps",
      description:
        "List the user's apps, which are pages that show their data: the name to use with the other tools, the title that the user sees, and what the app is for (null when nobody said).",
      inputSchema: noInputSchema,
      run: () => describeApps,
    }),
    defineTool({
      name: "save_app",
      description: `Create an app, or change an existing one. A separate writer makes the page from your brief, and a check follows before it is saved. This can take a few minutes.

- action: "create" for a new app, "change" for one that list_apps gives. A change replaces the page.
- name: lowercase words with hyphens, such as parcels-this-week. The user sees it as "Parcels this week".
- brief: what the app should show, or what to change, in plain words. The user reads it before they approve. The writer gets only this, the names and types of all tables and columns, and the page as it is now. It sees no rows and nothing of this chat.

When this fails, nothing was saved, and the answer says why.`,
      inputSchema: toToolInput(saveAppSchema),
      needsApproval: true,
      run: (input, turnEnd) => saveApp(input, modelChoice, turnEnd),
    }),
    defineTool({
      name: "delete_app",
      description: "Permanently delete an app by its name from list_apps. The data it shows stays.",
      inputSchema: toToolInput(deleteAppSchema),
      needsApproval: true,
      run: ({ name }) => Effect.as(deleteApp(name), { name, deleted: true }),
    }),
    defineTool({
      name: "save_note",
      description:
        "Save a note, which you then have in every chat. A note with the same topic is replaced, so give the whole new text. Refused when all notes together get too long.",
      inputSchema: toToolInput(saveNoteSchema),
      run: (input) =>
        Effect.map(saveNote(userId, input), () => {
          known.notes?.set(input.topic, input.text);
          return { topic: input.topic, saved: true };
        }),
    }),
    defineTool({
      name: "remove_note",
      description: "Remove the note with this topic, for every chat.",
      inputSchema: toToolInput(removeNoteSchema),
      run: ({ topic }) =>
        Effect.map(removeNote(userId, topic), () => {
          known.notes?.delete(topic);
          return { topic, removed: true };
        }),
    }),
  ];
}
