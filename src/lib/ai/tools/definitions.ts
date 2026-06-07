import { toolDefinition } from "@tanstack/ai";

import { createEntitySchema, createLinkSchema } from "#/lib/ontology/types.ts";

import {
  createEntityOutputSchema,
  createLinkOutputSchema,
  listEntitiesOutputSchema,
  listLinksOutputSchema,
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

export const ontologyToolDefinitions = [
  listEntitiesDef,
  createEntityDef,
  listLinksDef,
  createLinkDef,
] as const;
