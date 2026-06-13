import { toolDefinition } from "@tanstack/ai";

import {
  createEntitySchema,
  createLinkSchema,
  insertRowsSchema,
  listRowsSchema,
  updateEntitySchema,
} from "#/lib/ontology/types.ts";

import {
  createEntityOutputSchema,
  createLinkOutputSchema,
  insertRowsOutputSchema,
  listEntitiesOutputSchema,
  listLinksOutputSchema,
  listRowsOutputSchema,
  updateEntityOutputSchema,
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

export const updateEntityDef = toolDefinition({
  name: "modify_entity",
  description:
    "Add columns to an existing ontology entity. Only adding optional columns is supported; renaming entities/columns, removing columns, and changing column types are rejected. Required columns cannot be added when the table already has rows.",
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

export const ontologyToolDefinitions = [
  listEntitiesDef,
  createEntityDef,
  updateEntityDef,
  listLinksDef,
  createLinkDef,
  insertRowsDef,
  listRowsDef,
] as const;
