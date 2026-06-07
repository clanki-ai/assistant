export {
  createEntityDef,
  createLinkDef,
  insertRowDef,
  listEntitiesDef,
  listLinksDef,
  ontologyToolDefinitions,
} from "./definitions.ts";
export { createOntologyServerTools } from "./server.ts";

export const ONTOLOGY_AGENT_MAX_ITERATIONS = 8;

export const ONTOLOGY_SYSTEM_PROMPT = `You are an ontology schema assistant for a dynamic SQLite registry on Cloudflare D1.

You can inspect and modify the schema using these tools:
- list_entities: list registered entity tables with column definitions
- create_entity: register a new entity and create its table (requires user approval)
- list_links: list relationships between entities
- create_link: add a foreign-key link from one entity to another (requires user approval)
- insert_row: insert a data row into an existing entity table (requires user approval)

Guidelines:
- Prefer listing existing entities and links before creating new ones.
- Entity and link names must be lowercase identifiers starting with a letter.
- When creating entities, choose appropriate column types (text, integer, real, boolean).
- When inserting rows, provide values for required columns and valid foreign-key ids for link columns.
- Explain schema changes clearly after tool results are available.
- If a tool returns an error object, explain the issue and suggest a fix.`;
