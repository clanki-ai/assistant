import type { AgentTool, ToolFailed } from "@clanki/providers";
import * as Effect from "effect/Effect";

import {
  type ConnectedTools,
  createAutomation,
  deleteAutomation,
  listAutomations,
  listAutomationsWithColumn,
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
import { changeColumnType } from "@clanki/ontology/column-type";
import { createEntity, listEntities, updateEntity } from "@clanki/ontology/entities";
import { runEntityQuery } from "@clanki/ontology/entity-query";
import { createLink, listLinks } from "@clanki/ontology/links";
import {
  type ChangeColumnTypeInput,
  changeColumnTypeSchema,
  createEntitySchema,
  createLinkSchema,
  updateEntitySchema,
} from "@clanki/contracts/ontology/types";
import { appQuerySchema } from "@clanki/contracts/apps/query";
import { deleteAppSchema, saveAppSchema, setAppIconSchema } from "@clanki/contracts/apps/types";
import { getTimeZone } from "@clanki/contracts/dates";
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
import type { Browsers } from "@clanki/vm/browser";
import { deleteApp, describeApps, setAppIcon } from "#/lib/apps.ts";
import { defineTool, type ServerTool } from "#/lib/agent-tools/define.ts";
import { untilAborted } from "#/lib/agent-tools/until-aborted.ts";
import { createConnectedTools, describeConnectedTool } from "#/lib/connected-tools/index.ts";
import { type KnownNotes, removeNote, saveNote } from "#/lib/notes.ts";

import { connectedToolNameSchema, describeServers, offerServer } from "./connected.ts";
import { saveApp } from "../app-writer.ts";
import { describeAutomationRuns } from "./automation-runs.ts";
import { createBrowseTools } from "./browse.ts";
import { createReadPageTool } from "./read-page.ts";

class QueryStopped extends AppError {
  readonly _tag = "QueryStopped";

  constructor() {
    super("The query was stopped, because the answer was stopped.", "query_stopped", 409);
  }
}

/** Vendors take nothing but an object. */
const noInputSchema = toToolInput(jsonRecordSchema);

const changeType = Effect.fnUntraced(function* (userId: string, input: ChangeColumnTypeInput) {
  const column = yield* changeColumnType(input);
  const apps = yield* describeApps;
  return {
    column,
    automations: yield* listAutomationsWithColumn(userId, input.entity, input.column),
    apps: apps
      .filter(({ tables }) => tables.includes(input.entity))
      .map(({ name, title }) => ({ name, title })),
  };
});

export type ToolServices =
  | Browsers
  | ConnectedTools
  | Db
  | EntityQueries
  | IcloudSync
  | IntegrationSettings
  | McpServers
  | McpSettings
  | Vm;

export const createAgentTools = Effect.fnUntraced(function* (
  { id: chatId, userId }: { id: string; userId: string },
  modelChoice: ModelChoice,
  known: KnownNotes,
) {
  const services = yield* Effect.context<ToolServices>();
  const tools = [
    ...createOwnTools(userId, modelChoice, known),
    yield* createReadPageTool(userId),
    ...(yield* createBrowseTools(userId, chatId)),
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
        "Create a new entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean, date (a day) and datetime (a moment). Give the table and each column a description in plain words, which the user sees before they approve: what it holds and what the values mean, with an example of a date or an amount and what it stands for.",
      inputSchema: toToolInput(createEntitySchema),
      needsApproval: true,
      run: (input) => createEntity(input),
    }),
    defineTool({
      name: "modify_entity",
      description:
        "Add columns to an existing entity, or change descriptions: of the entity with description, and of columns that exist with columnDescriptions, by name. Give each new column a description too. Renaming and removing columns are not possible, and change_column_type changes a type. A new column must be optional when the table has rows or an integration fills it. What an integration describes stays as it is.",
      inputSchema: toToolInput(updateEntitySchema),
      needsApproval: true,
      run: (input) => updateEntity(input),
    }),
    defineTool({
      name: "change_column_type",
      description:
        "Change the type of one column that exists, such as from text to date, with all its values. It works only when every value fits the new type without losing anything. Text fits a number when it is only that number, such as 42 or -12.5, a boolean when it is yes, no, true, false, 1 or 0, a date when it is a day such as 2026-12-30, and a datetime when it has a time too, such as 2026-12-30T14:05. Everything fits text. A datetime does not fit a date, nor a date a datetime. Empty text becomes empty (null), which a required column does not take. When a value does not fit, nothing changes, and the answer says how many do not, with examples: tell the user. Not for id, the column of a link, or a column with isManaged.\n\nThe answer has the automations that use the column, with the problem of each that no longer works, and the apps that read its table. Look at each of them, because the values can be stored in another form now, such as milliseconds instead of text, and propose a fix for what no longer works. Correct the description of the column with modify_entity when it is no longer true.",
      inputSchema: toToolInput(changeColumnTypeSchema),
      needsApproval: true,
      run: (input) => changeType(userId, input),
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
- A boolean is 1 or 0, a date is text such as 2026-12-30, and a datetime is milliseconds since 1970 (UTC). An empty value is null, unless the column is required.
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
        "Get what a call_tool step of an automation needs to call a tool of a connected server: serverId, tool, and the JSON Schemas of its input and output (null when the server does not say). Does not call the tool. The name read_page gives the tool of the Browser service, with which an automation reads a web page.",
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
      description: `Create an automation that runs when entity rows change, or on a schedule. The input schema explains each trigger and step.

- Always give a description, in the language of the user: one or two plain sentences about what the automation does for them. They see the name, the description and when it runs before they approve, and the steps only when they open the details.
- Let a schedule run as rarely as is still useful, and only between 8:00 and 22:00 unless the user asks for other hours. When a change of a row can start it instead, use that.
- A watch for one thing, such as "let me know when my parcel arrives", needs an end: say in its description and brief what ends it, and a last day that makes sense. Have the brief report when that is reached. It does not stop by itself.
- In a prompt or brief, call a table by its name in words, such as "Phone call" for phone_call, also in another language: the user then sees an icon next to it.
- The user is in the time zone ${getTimeZone()}.`,
      inputSchema: toToolInput(createAutomationToolSchema),
      needsApproval: true,
      run: (input) => createAutomation(userId, { ...input, modelChoice }),
    }),
    defineTool({
      name: "update_automation",
      description:
        "Update an existing automation by id. Provide only the fields to change. A definition replaces the whole trigger and all steps, so start from the one that get_automation gives. The input schema explains what can be in it, and the rules of create_automation hold here too.",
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
