import type { AgentTool, ToolFailed } from "@clanki/providers";
import * as Effect from "effect/Effect";

import {
  type ConnectedTools,
  createAutomation,
  deleteAutomation,
  listAutomations,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations";
import {
  automationIdSchema,
  createAutomationToolSchema,
  searchAutomationRunsSchema,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { createEntity, listEntities, updateEntity } from "@clanki/ontology/entities";
import { runEntityQuery } from "@clanki/ontology/entity-query";
import { createLink, listLinks } from "@clanki/ontology/links";
import {
  createEntitySchema,
  createLinkSchema,
  updateEntitySchema,
} from "@clanki/contracts/ontology/types";
import { appQuerySchema } from "@clanki/contracts/apps/query";
import { deleteAppSchema, saveAppSchema, setAppIconSchema } from "@clanki/contracts/apps/types";
import { AppError } from "@clanki/contracts/errors";
import { OFFER_SERVER_TOOL, offerServerSchema } from "@clanki/contracts/integrations/mcp";
import { jsonRecordSchema } from "@clanki/contracts/parse";
import { removeNoteSchema, saveNoteSchema } from "@clanki/contracts/notes/types";
import { toToolInput } from "@clanki/contracts/tool-input";
import type { IcloudSync, IntegrationSettings } from "@clanki/integrations";
import type { EntityQueries } from "@clanki/db/entity-queries";
import type { Db } from "@clanki/db/service";
import type { McpServers } from "@clanki/mcp/servers";
import type { McpSettings } from "@clanki/mcp/settings";
import type { Vm } from "@clanki/vm";
import { deleteApp, describeApps, setAppIcon } from "#/lib/apps.ts";
import { defineTool, type ServerTool } from "#/lib/agent-tools/define.ts";
import { untilAborted } from "#/lib/agent-tools/until-aborted.ts";
import { createConnectedTools, describeConnectedTool } from "#/lib/connected-tools/index.ts";
import { type KnownNotes, removeNote, saveNote } from "#/lib/notes.ts";

import { connectedToolNameSchema, describeServers, offerServer } from "./connected.ts";
import { saveApp } from "../app-writer.ts";
import { describeAutomationRuns } from "./automation-runs.ts";
import { createReadPageTool } from "./read-page.ts";

class QueryStopped extends AppError {
  readonly _tag = "QueryStopped";

  constructor() {
    super("The query was stopped, because the answer was stopped.", "query_stopped", 409);
  }
}

/** Vendors take nothing but an object. */
const noInputSchema = toToolInput(jsonRecordSchema);

export type ToolServices =
  | ConnectedTools
  | Db
  | EntityQueries
  | IcloudSync
  | IntegrationSettings
  | McpServers
  | McpSettings
  | Vm;

export const createAgentTools = Effect.fnUntraced(function* (
  userId: string,
  modelChoice: ModelChoice,
  known: KnownNotes,
) {
  const services = yield* Effect.context<ToolServices>();
  const tools = [
    ...createOwnTools(userId, modelChoice, known),
    yield* createReadPageTool(userId),
    ...(yield* createConnectedTools(userId)),
  ];
  type Execute = (
    ...args: Parameters<AgentTool["execute"]>
  ) => Effect.Effect<unknown, ToolFailed, ToolServices>;
  const withServices =
    (execute: Execute): AgentTool["execute"] =>
    (...args) =>
      Effect.provideContext(execute(...args), services);
  return tools.map((tool): ServerTool => {
    const execute = withServices(tool.execute);
    return "prepare" in tool
      ? { ...tool, prepare: withServices(tool.prepare), execute }
      : { ...tool, execute };
  });
});

/** @internal Exported for its tests. */
export function createOwnTools(userId: string, modelChoice: ModelChoice, known: KnownNotes) {
  return [
    defineTool({
      name: "list_entities",
      description:
        "List all entities (the user's tables) and their columns, with a description of what each one holds, or null when nobody gave one. managedBy names the integration that fills the table, and isManaged marks the columns that only this integration can change.",
      inputSchema: noInputSchema,
      run: () => listEntities(),
    }),
    defineTool({
      name: "create_entity",
      description:
        "Create a new entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean. Give the table and each column a description in plain words, which the user sees before they approve: what it holds and what the values mean, with an example of a date or an amount and what it stands for.",
      inputSchema: toToolInput(createEntitySchema),
      needsApproval: true,
      run: (input) => createEntity(input),
    }),
    defineTool({
      name: "modify_entity",
      description:
        "Add columns to an existing entity, or change descriptions: of the entity with description, and of columns that exist with columnDescriptions, by name. Give each new column a description too. Renaming, removing columns and changing column types are not possible. A new column must be optional when the table has rows or an integration fills it. What an integration describes stays as it is.",
      inputSchema: toToolInput(updateEntitySchema),
      needsApproval: true,
      run: (input) => updateEntity(input),
    }),
    defineTool({
      name: "list_links",
      description:
        "List all links (foreign-key relationships between entities). The column of a link is called {linkName}_id.",
      inputSchema: noInputSchema,
      run: () => listLinks,
    }),
    defineTool({
      name: "create_link",
      description:
        "Create a link from a source entity to a target entity by adding a foreign-key column on the source table. Source and target must be different existing entities. The link name must be a lowercase identifier.",
      inputSchema: toToolInput(createLinkSchema),
      needsApproval: true,
      run: (input) => createLink(input),
    }),
    defineTool({
      name: "query_rows",
      description: `Read rows of the user's tables with SQL. This changes nothing.

- sql: one SELECT for SQLite, which can join, group and search. params: an array with the value for each ? in it.
- The table of an entity is named "entity_" and then the name of the entity, such as entity_parcel for parcel. Its columns have the names that list_entities gives, and there is always an id. No other tables exist for it.
- A boolean is 1 or 0. An empty value is null, unless the column is required.
- A query may take 5 seconds and give 5,000 rows, and a long answer is cut off after about 38,000 characters. So name the columns you need instead of *, leave out long texts such as the body of a mail unless you need them, and filter, group and limit in SQL.`,
      inputSchema: toToolInput(appQuerySchema),
      run: (input, turnEnd) =>
        untilAborted(
          turnEnd,
          Effect.map(runEntityQuery(input, "everything"), ({ rows }) => rows),
          () => new QueryStopped(),
        ),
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
      name: "list_automation_runs",
      description:
        "List the runs of the user's automations, newest first: when each one ran, what started it, the error when it failed, and what each step gave ({ skipped: true } when its condition was not met). Give automationId for the runs of one automation, and status for only those that are pending, running, success or failed. Long texts are shortened. The definition can have changed since a run.",
      inputSchema: toToolInput(searchAutomationRunsSchema),
      run: (search) => describeAutomationRuns(userId, search),
    }),
    defineTool({
      name: "get_connected_tool",
      description:
        "Get what a call_tool step of an automation needs to call a tool of a connected server: serverId, tool, the JSON Schemas of its input and output (null when the server does not say), and what the step gives to later steps, such as whether the answer changed since the last run. Does not call the tool. The name read_page gives the tool of the Browser service, with which an automation reads a web page.",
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
        "Show the user a card in this chat to connect a server, or to sign in to it again. This connects nothing: only the user can do that, in the card, which then has a button to go on. You get the tools of the server with their next message, so end your answer after this. In a web browser the card and the settings cannot connect anything, and the card says to open the Clanki app on a computer or phone: when the user sees no way to connect, tell them that instead of showing the card again.",
      inputSchema: toToolInput(offerServerSchema),
      run: ({ server }) => offerServer(userId, server),
    }),
    defineTool({
      name: "create_automation",
      description: `Create an automation that runs when entity rows change, or on a schedule.

Trigger types: row.created, row.updated, row.deleted on a specific entity. Optional filter.all clauses use field/op/value (eq, neq, contains, starts_with, ends_with, gt, gte, lt, lte, is_null, is_not_null).

For a schedule, use trigger { "type": "schedule", "cron": "0 8 * * 1-5", "timeZone": "Europe/Amsterdam" }. The cron expression has 5 fields: minute, hour, day of the month, month, day of the week. The server is in the time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}; use that unless the user says otherwise. Steps can use {{trigger.scheduledAt}} and {{trigger.previousAt}} (null on the first run), which are ISO times in UTC. There is no trigger.row, and no step but start_task can search or list rows. After the server was off or asleep, the automation runs once, not once for each time it missed.

Step types (each needs a unique lowercase key):
- run_agent: LLM step with prompt; requires outputSchema. It uses the model of this chat, and only the user can pick another, on the page of the automation. Use context to choose which of the user's data goes into the prompt (path-based values from trigger/steps, or entity_row lookups), and only the fields it needs, never the full trigger row by default. Example context: [{ "source": "path", "path": "trigger.row", "fields": ["title", "notes"] }, { "source": "entity_row", "entity": "shop", "rowId": "{{trigger.row.shop_id}}", "fields": ["name"] }].
- start_task: only on a schedule. Starts a background task with your tools, such as searching mail and rows, and the web. It cannot open a web page: use call_tool with read_page for that. Its report comes to this chat, where you tell the user what matters: { "key": "look", "type": "start_task", "brief": "…" }. Use it when the work has to look things up or needs judgment, such as "every morning, tell me which mail needs me", and use run_agent only to turn data that the steps already have into fields for later steps. The task sees nothing of this chat, so the brief stands on its own: the goal, what you know already, where to look, what to report, and what not to do. The user can read it before they approve, so write it in their language. Templates in it can only be {{trigger.scheduledAt}} and {{trigger.previousAt}}, which is empty on the first run, so say what to do then. A change that the task wants to make waits for the approval of the user, except with a tool of a connected server that they always allow, so use it for looking and telling, and the steps below to write rows. Later steps get nothing of what it found. The task has the name of the automation, and its model, as with run_agent.
- insert_row / update_row / upsert_row: write rows. When an integration fills the table (managedBy in list_entities), only update_row works, and only on columns without isManaged. Values support templates like {{trigger.rowId}}, {{trigger.row.subject}}, {{steps.classify.tracking_code}}.
- webhook: POST/PUT/PATCH to a URL.
- send_notification: notifies the user on their phones, with a message and an optional title. Both support the same templates as values. Keep them short, and put in only what the user needs, because Expo and Apple deliver the text. Only phones with the Clanki app get it, after the user turned on "Notify this phone" in the settings of the app: tell them so. Steps after it can use {{steps.<key>.phones}}, the number of phones.
- call_tool: call a tool of a connected server directly, without an LLM: { "key": "notify", "type": "call_tool", "serverId": "…", "tool": "send_message", "input": { "text": "New parcel: {{trigger.row.carrier}}" } }. Call get_connected_tool first for serverId, tool and the schemas. input must match the input schema; templates work at any depth, and a value that is only a template keeps its type, and is left out when it is empty. Later steps can use {{steps.notify.output.field}} (the structured answer, or the JSON in its text; items of a list as {{steps.notify.output.items.0.id}}) and {{steps.notify.text}}. When the tool has no output schema, nobody knows the fields, so use run_agent on steps.notify.text, or fields you have seen in an answer.

Always give a description, in the language of the user: one or two plain sentences about what the automation does for them. They see the name, the description and when it runs before they approve, and the steps only when they open the details.

In a prompt or brief, call a table by its name in words, such as "Phone call" for phone_call, also in another language: the user then sees an icon next to it.

Definition shape: { version: 1, trigger: { type, entity, filter? } or { type: "schedule", cron, timeZone }, steps: [...] }.`,
      inputSchema: toToolInput(createAutomationToolSchema),
      needsApproval: true,
      run: (input) => createAutomation(userId, { ...input, modelChoice }),
    }),
    defineTool({
      name: "update_automation",
      description:
        "Update an existing automation by id. Provide only the fields to change. A definition replaces the whole trigger and all steps, so start from the one that get_automation gives. create_automation explains what can be in it.",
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
        "List the user's apps, which are pages that show their data: the name to use with the other tools, the title that the user sees, what the app is for (null when nobody said), its icon, and the tables that it may read.",
      inputSchema: noInputSchema,
      run: () => describeApps,
    }),
    defineTool({
      name: "save_app",
      description: `Create an app, or change an existing one. A separate writer makes the page from your brief, and a check follows before it is saved. This can take a few minutes.

- action: "create" for a new app, "change" for one that list_apps gives. A change replaces the page.
- name: lowercase words with hyphens, such as parcels-this-week. The user sees it as "Parcels this week".
- brief: what the app should show, or what to change, in plain words. The user reads it before they approve. The writer gets only this, the names, types and descriptions of the tables below and their columns, and the page as it is now. It sees no rows and nothing of this chat.
- tables: the names of all entities that the app may read, as list_entities gives them. The user approves them, and the app can read nothing else. Take every table that the brief needs, also those that it only links to, and no other. For a change, give the complete list: start from the tables that list_apps gives, and add or leave out what the change asks for.
- icon: the symbol and color that the user knows the app by. Always choose one that fits for a new app, with another color than the other apps when you can. Leave it out of a change to keep the icon.

When this fails, nothing was saved, and the answer says why.`,
      inputSchema: toToolInput(saveAppSchema),
      needsApproval: true,
      run: (input, turnEnd) => saveApp(input, modelChoice, turnEnd),
    }),
    defineTool({
      name: "set_app_icon",
      description:
        "Give an app from list_apps another icon. Its page stays as it is. Only when the user asks for it.",
      inputSchema: toToolInput(setAppIconSchema),
      run: (input) => Effect.as(setAppIcon(input), { ...input, saved: true }),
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
