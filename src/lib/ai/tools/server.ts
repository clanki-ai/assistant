import { getRequest } from "@tanstack/react-start/server";

import { withRowWriteContextAsync } from "#/lib/automations/write-context.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { createEntity, listEntities, updateEntity } from "#/lib/ontology/entities.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { deleteRow, insertRows, listRows, updateRow } from "#/lib/ontology/rows.ts";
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
  createEntityDef,
  createLinkDef,
  deleteRowDef,
  insertRowsDef,
  listEntitiesDef,
  listLinksDef,
  listRowsDef,
  updateEntityDef,
  updateRowDef,
} from "./definitions.ts";
import { runOntologyTool } from "./run.ts";
import { serializeCreatedAt } from "./serialize.ts";

async function withChatWriteContext<T>(fn: () => Promise<T>): Promise<T> {
  const session = await getSessionFromRequest(getRequest());
  if (!session?.user.id) {
    return fn();
  }

  return withRowWriteContextAsync({ source: { type: "chat", userId: session.user.id } }, fn);
}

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
      return runOntologyTool(async () =>
        withChatWriteContext(() => insertRows(parsed.entity, parsed.rows)),
      );
    }),
    listRowsDef.server(async (input) => {
      const parsed = listRowsSchema.parse(input);
      const { entity, ...options } = parsed;
      return runOntologyTool(async () => listRows(entity, options));
    }),
    updateRowDef.server(async (input) => {
      const parsed = updateRowSchema.parse(input);
      return runOntologyTool(async () =>
        withChatWriteContext(() => updateRow(parsed.entity, parsed.rowId, parsed.values)),
      );
    }),
    deleteRowDef.server(async (input) => {
      const parsed = deleteRowSchema.parse(input);
      return runOntologyTool(async () =>
        withChatWriteContext(() => deleteRow(parsed.entity, parsed.rowId)),
      );
    }),
  ];
}
