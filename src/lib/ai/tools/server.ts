import { getRequest } from "@tanstack/react-start/server";

import {
  createAutomation,
  deleteAutomation,
  getAutomationById,
  listAutomations,
  updateAutomation,
} from "#/lib/automations/registry.ts";
import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "#/lib/automations/types.ts";
import { withRowWriteContextAsync } from "#/lib/automations/write-context.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { AutomationError } from "#/lib/automations/errors.ts";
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
  createAutomationDef,
  createEntityDef,
  createLinkDef,
  deleteAutomationDef,
  deleteRowDef,
  getAutomationDef,
  insertRowsDef,
  listAutomationsDef,
  listEntitiesDef,
  listLinksDef,
  listRowsDef,
  updateAutomationDef,
  updateEntityDef,
  updateRowDef,
} from "./definitions.ts";
import { runOntologyTool } from "./run.ts";
import { serializeAutomation, serializeCreatedAt } from "./serialize.ts";

async function withChatWriteContext<T>(fn: () => Promise<T>): Promise<T> {
  const session = await getSessionFromRequest(getRequest());
  if (!session?.user.id) {
    return fn();
  }

  return withRowWriteContextAsync({ source: { type: "chat", userId: session.user.id } }, fn);
}

async function requireChatUserId(): Promise<string> {
  const session = await getSessionFromRequest(getRequest());
  const userId = session?.user.id;
  if (!userId) {
    throw new AutomationError("You must be signed in to manage automations", "unauthorized", 401);
  }

  return userId;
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
    listAutomationsDef.server(async () => {
      const userId = await requireChatUserId();

      return runOntologyTool(async () => {
        const automations = await listAutomations(userId);
        return automations.map(({ id, name }) => ({ id, name }));
      });
    }),
    getAutomationDef.server(async (input) => {
      const parsed = automationIdSchema.parse(input);
      const userId = await requireChatUserId();

      return runOntologyTool(async () => {
        const automation = await getAutomationById(parsed.id, userId);
        if (!automation) {
          throw new AutomationError(
            `Automation ${parsed.id} not found`,
            "automation_not_found",
            404,
          );
        }

        return serializeAutomation(automation);
      });
    }),
    createAutomationDef.server(async (input) => {
      const parsed = createAutomationSchema.parse(input);
      const userId = await requireChatUserId();

      return runOntologyTool(async () =>
        serializeAutomation(await createAutomation(userId, parsed)),
      );
    }),
    updateAutomationDef.server(async (input) => {
      const parsed = updateAutomationToolSchema.parse(input);
      const userId = await requireChatUserId();
      const { id, ...updates } = parsed;

      return runOntologyTool(async () =>
        serializeAutomation(await updateAutomation(id, userId, updates)),
      );
    }),
    deleteAutomationDef.server(async (input) => {
      const parsed = automationIdSchema.parse(input);
      const userId = await requireChatUserId();

      return runOntologyTool(async () => {
        await deleteAutomation(parsed.id, userId);
        return { id: parsed.id, deleted: true as const };
      });
    }),
  ];
}
