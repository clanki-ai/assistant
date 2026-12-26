import type { AgentTool } from "@clanki/providers";
import { z } from "zod";

import { AutomationError } from "@clanki/engine/automations/errors";
import {
  createAutomation,
  deleteAutomation,
  getAutomationById,
  listAutomations,
  updateAutomation,
} from "@clanki/engine/automations/registry";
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
import { withRowWriteContextAsync } from "@clanki/ontology/write-context";

import { runAgentTool } from "./run.ts";
import { serializeAutomation, serializeCreatedAt } from "./serialize.ts";

const noInputSchema = z.object({});

function defineTool<Schema extends z.ZodObject>(definition: {
  name: string;
  description: string;
  inputSchema: Schema;
  needsApproval?: true;
  run: (input: z.output<Schema>) => Promise<unknown>;
}): AgentTool {
  const { run, needsApproval = false, ...tool } = definition;
  return {
    ...tool,
    needsApproval,
    execute: async (input) => {
      const parsed = tool.inputSchema.parse(input);
      return runAgentTool(() => run(parsed));
    },
  };
}

/** Everything the assistant can do, on behalf of this user. */
export function createAgentTools(userId: string): AgentTool[] {
  const writeRows = <T>(write: () => Promise<T>) =>
    withRowWriteContextAsync({ source: { type: "chat", userId } }, write);

  return [
    defineTool({
      name: "list_entities",
      description:
        "List all entities (dynamic SQLite tables) registered in the schema, including each table's column definitions.",
      inputSchema: noInputSchema,
      run: async () => (await listEntities()).map((item) => serializeCreatedAt(item)),
    }),
    defineTool({
      name: "create_entity",
      description:
        "Create a new entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean.",
      inputSchema: createEntitySchema,
      needsApproval: true,
      run: async (input) => serializeCreatedAt(await createEntity(input)),
    }),
    defineTool({
      name: "modify_entity",
      description:
        "Add columns to an existing entity. Only adding optional columns is supported; renaming entities/columns, removing columns, and changing column types are rejected. Required columns cannot be added when the table already has rows.",
      inputSchema: updateEntitySchema,
      needsApproval: true,
      run: async (input) => serializeCreatedAt(await updateEntity(input)),
    }),
    defineTool({
      name: "list_links",
      description: "List all links (foreign-key relationships between entities).",
      inputSchema: noInputSchema,
      run: async () => (await listLinks()).map((item) => serializeCreatedAt(item)),
    }),
    defineTool({
      name: "create_link",
      description:
        "Create a link from a source entity to a target entity by adding a foreign-key column on the source table. Source and target must be different existing entities.",
      inputSchema: createLinkSchema,
      needsApproval: true,
      run: async (input) => serializeCreatedAt(await createLink(input)),
    }),
    defineTool({
      name: "insert_rows",
      description:
        "Insert one or more rows into an existing entity table (up to 100 rows). Each row must provide values for required columns and valid foreign-key ids for link columns.",
      inputSchema: insertRowsSchema,
      run: ({ entity, rows }) => writeRows(() => insertRows(entity, rows)),
    }),
    defineTool({
      name: "list_rows",
      description:
        "Read rows from an existing entity table. Supports optional equality filters, sorting by a column, and a result limit (default 100, max 1000).",
      inputSchema: listRowsSchema,
      run: ({ entity, ...options }) => listRows(entity, options),
    }),
    defineTool({
      name: "update_row",
      description:
        "Update an existing row in a user-managed entity table by id. Provide only the columns to change; at least one value is required. Cannot modify integration-managed tables (e.g. email, person). Foreign-key link columns must reference existing target rows.",
      inputSchema: updateRowSchema,
      run: ({ entity, rowId, values }) => writeRows(() => updateRow(entity, rowId, values)),
    }),
    defineTool({
      name: "delete_row",
      description:
        "Delete an existing row from a user-managed entity table by id. Cannot modify integration-managed tables (e.g. email, person). Fails if other rows still reference this row through link columns.",
      inputSchema: deleteRowSchema,
      run: ({ entity, rowId }) => writeRows(() => deleteRow(entity, rowId)),
    }),
    defineTool({
      name: "list_automations",
      description: "List the names of all automations owned by the signed-in user.",
      inputSchema: noInputSchema,
      run: async () => (await listAutomations(userId)).map(({ id, name }) => ({ id, name })),
    }),
    defineTool({
      name: "get_automation",
      description:
        "Get the full definition of an automation by id, including trigger, steps, enabled state, and metadata.",
      inputSchema: automationIdSchema,
      run: async ({ id }) => {
        const automation = await getAutomationById(id, userId);
        if (!automation) {
          throw new AutomationError(`Automation ${id} not found`, "automation_not_found", 404);
        }
        return serializeAutomation(automation);
      },
    }),
    defineTool({
      name: "create_automation",
      description: `Create an event-driven automation that runs when entity rows change.

Trigger types: row.created, row.updated, row.deleted on a specific entity. Optional filter.all clauses use field/op/value (eq, neq, contains, starts_with, ends_with, gt, gte, lt, lte, is_null, is_not_null).

Step types (each needs a unique lowercase key):
- run_agent — LLM step with prompt; requires outputSchema and/or tools. Use context to inject the user's data into the prompt (path-based values from trigger/steps, or entity_row lookups). Example context: [{ "source": "path", "path": "trigger.row", "fields": ["subject", "body_text"] }, { "source": "entity_row", "entity": "person", "rowId": "{{trigger.row.sender_id}}", "fields": ["name", "email"] }].
- insert_row / update_row / upsert_row — write to user-managed entities only (not email or person). Values support templates like {{trigger.rowId}}, {{trigger.row.subject}}, {{steps.classify.tracking_code}}.
- webhook — POST/PUT/PATCH to a URL.

Definition shape: { version: 1, trigger: { type, entity, filter? }, steps: [...] }.`,
      inputSchema: createAutomationSchema,
      needsApproval: true,
      run: async (input) => serializeAutomation(await createAutomation(userId, input)),
    }),
    defineTool({
      name: "update_automation",
      description:
        "Update an existing automation by id. Provide only the fields to change: name, description, enabled, and/or definition (trigger + steps).",
      inputSchema: updateAutomationToolSchema,
      needsApproval: true,
      run: async ({ id, ...updates }) =>
        serializeAutomation(await updateAutomation(id, userId, updates)),
    }),
    defineTool({
      name: "delete_automation",
      description: "Permanently delete an automation by id.",
      inputSchema: automationIdSchema,
      needsApproval: true,
      run: async ({ id }) => {
        await deleteAutomation(id, userId);
        return { id, deleted: true };
      },
    }),
  ];
}
