import { toolDefinition } from "@tanstack/ai";

import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "#/lib/automations/types.ts";
import {
  createEntitySchema,
  createLinkSchema,
  deleteRowSchema,
  insertRowsSchema,
  listRowsSchema,
  updateEntitySchema,
  updateRowSchema,
} from "#/lib/ontology/types.ts";

import {
  createAutomationOutputSchema,
  createEntityOutputSchema,
  createLinkOutputSchema,
  deleteAutomationOutputSchema,
  deleteRowOutputSchema,
  getAutomationOutputSchema,
  insertRowsOutputSchema,
  listAutomationsOutputSchema,
  listEntitiesOutputSchema,
  listLinksOutputSchema,
  listRowsOutputSchema,
  updateAutomationOutputSchema,
  updateEntityOutputSchema,
  updateRowOutputSchema,
} from "./schemas.ts";

export const listEntitiesDef = toolDefinition({
  name: "list_entities",
  description:
    "List all ontology entities (dynamic SQLite tables) registered in the schema, including each entity's description and its column definitions (with column descriptions when set).",
  outputSchema: listEntitiesOutputSchema,
});

export const createEntityDef = toolDefinition({
  name: "create_entity",
  description:
    "Create a new ontology entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean. Provide an optional entity-level `description` and an optional `description` on each column to document what the entity and its fields are for.",
  inputSchema: createEntitySchema,
  outputSchema: createEntityOutputSchema,
  needsApproval: true,
});

export const updateEntityDef = toolDefinition({
  name: "modify_entity",
  description:
    "Modify an existing ontology entity. Supports adding optional columns (`addColumns`, each may include a `description`), setting or clearing the entity `description` (pass null to clear), and documenting existing columns via `setColumnDescriptions` (each entry has `name` and `description`, where null clears it). Renaming entities/columns, removing columns, and changing column types are rejected. Required columns cannot be added when the table already has rows.",
  inputSchema: updateEntitySchema,
  outputSchema: updateEntityOutputSchema,
  needsApproval: true,
});

export const listLinksDef = toolDefinition({
  name: "list_links",
  description: "List all ontology links (foreign-key relationships between entities).",
  outputSchema: listLinksOutputSchema,
});

export const createLinkDef = toolDefinition({
  name: "create_link",
  description:
    "Create a link from a source entity to a target entity by adding a foreign-key column on the source table. Source and target must be different existing entities.",
  inputSchema: createLinkSchema,
  outputSchema: createLinkOutputSchema,
  needsApproval: true,
});

export const insertRowsDef = toolDefinition({
  name: "insert_rows",
  description:
    "Insert one or more rows into an existing entity table (up to 100 rows). Each row must provide values for required columns and valid foreign-key ids for link columns.",
  inputSchema: insertRowsSchema,
  outputSchema: insertRowsOutputSchema,
});

export const listRowsDef = toolDefinition({
  name: "list_rows",
  description:
    "Read rows from an existing entity table. Supports optional equality filters, sorting by a column, and a result limit (default 100, max 1000).",
  inputSchema: listRowsSchema,
  outputSchema: listRowsOutputSchema,
});

export const updateRowDef = toolDefinition({
  name: "update_row",
  description:
    "Update an existing row in a user-managed entity table by id. Provide only the columns to change; at least one value is required. Cannot modify integration-managed tables (e.g. email, person). Foreign-key link columns must reference existing target rows.",
  inputSchema: updateRowSchema,
  outputSchema: updateRowOutputSchema,
});

export const deleteRowDef = toolDefinition({
  name: "delete_row",
  description:
    "Delete an existing row from a user-managed entity table by id. Cannot modify integration-managed tables (e.g. email, person). Fails if other rows still reference this row through link columns.",
  inputSchema: deleteRowSchema,
  outputSchema: deleteRowOutputSchema,
});

export const listAutomationsDef = toolDefinition({
  name: "list_automations",
  description: "List the names of all automations owned by the signed-in user.",
  outputSchema: listAutomationsOutputSchema,
});

export const getAutomationDef = toolDefinition({
  name: "get_automation",
  description:
    "Get the full definition of an automation by id, including trigger, steps, enabled state, and metadata.",
  inputSchema: automationIdSchema,
  outputSchema: getAutomationOutputSchema,
});

export const createAutomationDef = toolDefinition({
  name: "create_automation",
  description: `Create an event-driven automation that runs when ontology rows change.

Trigger types: row.created, row.updated, row.deleted on a specific entity. Optional filter.all clauses use field/op/value (eq, neq, contains, starts_with, ends_with, gt, gte, lt, lte, is_null, is_not_null).

Step types (each needs a unique lowercase key):
- run_agent — LLM step with prompt; requires outputSchema and/or tools. Use context to inject ontology data into the prompt (path-based values from trigger/steps, or entity_row lookups). Example context: [{ "source": "path", "path": "trigger.row", "fields": ["subject", "body_text"] }, { "source": "entity_row", "entity": "person", "rowId": "{{trigger.row.sender_id}}", "fields": ["name", "email"] }].
- insert_row / update_row / upsert_row — write to user-managed entities only (not email or person). Values support templates like {{trigger.rowId}}, {{trigger.row.subject}}, {{steps.classify.tracking_code}}.
- webhook — POST/PUT/PATCH to a URL.

Definition shape: { version: 1, trigger: { type, entity, filter? }, steps: [...] }.`,
  inputSchema: createAutomationSchema,
  outputSchema: createAutomationOutputSchema,
  needsApproval: true,
});

export const updateAutomationDef = toolDefinition({
  name: "update_automation",
  description:
    "Update an existing automation by id. Provide only the fields to change: name, description, enabled, and/or definition (trigger + steps).",
  inputSchema: updateAutomationToolSchema,
  outputSchema: updateAutomationOutputSchema,
  needsApproval: true,
});

export const deleteAutomationDef = toolDefinition({
  name: "delete_automation",
  description: "Permanently delete an automation by id.",
  inputSchema: automationIdSchema,
  outputSchema: deleteAutomationOutputSchema,
  needsApproval: true,
});
