import { createEntity, listEntities, updateEntity } from "#/lib/ontology/entities.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { insertRows, listRows } from "#/lib/ontology/rows.ts";
import {
  createEntitySchema,
  createLinkSchema,
  insertRowsSchema,
  listRowsSchema,
  updateEntitySchema,
} from "#/lib/ontology/types.ts";

import {
  createEntityDef,
  createLinkDef,
  insertRowsDef,
  listEntitiesDef,
  listLinksDef,
  listRowsDef,
  updateEntityDef,
} from "./definitions.ts";
import { runOntologyTool } from "./run.ts";
import { serializeCreatedAt } from "./serialize.ts";

export function createOntologyServerTools() {
  return [
    listEntitiesDef.server(async () =>
      runOntologyTool(async () => {
        const entities = await listEntities();
        return entities.map(serializeCreatedAt);
      }),
    ),
    createEntityDef.server(async (input) => {
      const parsed = createEntitySchema.parse(input);
      return runOntologyTool(async () => serializeCreatedAt(await createEntity(parsed)));
    }),
    updateEntityDef.server(async (input) => {
      const parsed = updateEntitySchema.parse(input);
      return runOntologyTool(async () => serializeCreatedAt(await updateEntity(parsed)));
    }),
    listLinksDef.server(async () =>
      runOntologyTool(async () => {
        const links = await listLinks();
        return links.map(serializeCreatedAt);
      }),
    ),
    createLinkDef.server(async (input) => {
      const parsed = createLinkSchema.parse(input);
      return runOntologyTool(async () => serializeCreatedAt(await createLink(parsed)));
    }),
    insertRowsDef.server(async (input) => {
      const parsed = insertRowsSchema.parse(input);
      return runOntologyTool(async () => insertRows(parsed.entity, parsed.rows));
    }),
    listRowsDef.server(async (input) => {
      const parsed = listRowsSchema.parse(input);
      const { entity, ...options } = parsed;
      return runOntologyTool(async () => listRows(entity, options));
    }),
  ];
}
