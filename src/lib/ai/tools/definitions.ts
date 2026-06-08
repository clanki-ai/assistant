import { toolDefinition } from "@tanstack/ai";

import {
  createEntitySchema,
  createLinkSchema,
  insertRowSchema,
  insertRowsSchema,
  listRowsSchema,
} from "#/lib/ontology/types.ts";

import {
  createEntityOutputSchema,
  createLinkOutputSchema,
  insertRowOutputSchema,
  insertRowsOutputSchema,
  listEntitiesOutputSchema,
  listLinksOutputSchema,
  listRowsOutputSchema,
} from "./schemas.ts";

export const listEntitiesDef = toolDefinition({
  name: "list_entities",
  description:
    "List all ontology entities (dynamic SQLite tables) registered in the schema, including each table's column definitions.",
  outputSchema: listEntitiesOutputSchema,
});

export const createEntityDef = toolDefinition({
  name: "create_entity",
  description:
    "Create a new ontology entity and its backing table. Entity and column names must be lowercase identifiers (^[a-z][a-z0-9_]*$). Column types: text, integer, real, boolean.",
  inputSchema: createEntitySchema,
  outputSchema: createEntityOutputSchema,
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

export const insertRowDef = toolDefinition({
  name: "insert_row",
  description:
    "Insert a single row into an existing entity table. Provide column values matching the entity schema. Foreign-key columns must reference existing target rows. Prefer insert_rows when adding multiple rows at once.",
  inputSchema: insertRowSchema,
  outputSchema: insertRowOutputSchema,
  needsApproval: true,
});

export const insertRowsDef = toolDefinition({
  name: "insert_rows",
  description:
    "Insert multiple rows into an existing entity table in one operation (up to 100 rows). Each row must provide values for required columns and valid foreign-key ids for link columns.",
  inputSchema: insertRowsSchema,
  outputSchema: insertRowsOutputSchema,
  needsApproval: true,
});

export const listRowsDef = toolDefinition({
  name: "list_rows",
  description:
    "Read rows from an existing entity table. Supports optional equality filters, sorting by a column, and a result limit (default 100, max 1000).",
  inputSchema: listRowsSchema,
  outputSchema: listRowsOutputSchema,
});

export const ontologyToolDefinitions = [
  listEntitiesDef,
  createEntityDef,
  listLinksDef,
  createLinkDef,
  insertRowDef,
  insertRowsDef,
  listRowsDef,
] as const;
