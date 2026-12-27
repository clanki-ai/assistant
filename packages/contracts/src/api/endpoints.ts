import * as Schema from "effect/Schema";

import { appQueryAnswerSchema, appQuerySchema } from "../apps/query.ts";
import { appSchema, appSummarySchema } from "../apps/types.ts";
import {
  automationRecordSchema,
  automationRunRecordSchema,
  createAutomationSchema,
  updateAutomationSchema,
} from "../automations/types.ts";
import { questionReplySchema } from "../chats/questions.ts";
import {
  chatSchema,
  chatSummarySchema,
  toolCallDecisionSchema,
  createChatSchema,
  updateChatSchema,
  userMessageSchema,
} from "../chats/types.ts";
import { connectMailboxSchema } from "../integrations/mail/types.ts";
import {
  addMcpServerSchema,
  mcpServerRecordSchema,
  mcpSignInAnswerSchema,
  mcpSignInStepSchema,
  mcpToolApprovalSchema,
  renameMcpServerSchema,
} from "../integrations/mcp.ts";
import { integrationRecordSchema } from "../integrations/types.ts";
import {
  createEntitySchema,
  entityRecordSchema,
  insertRowsBodySchema,
  linkRecordSchema,
  listRowsQuerySchema,
  rowRecordSchema,
  updateRowBodySchema,
} from "../ontology/types.ts";
import { noteSchema } from "../notes/types.ts";
import { accountEmailSchema } from "../connect/account.ts";
import { connectStateSchema, switchConnectSchema } from "./connect.ts";
import { topics } from "../topics.ts";
import { defineApi, endpoint, noContent, notJson } from "./contract.ts";
import { desktopUpdateSchema } from "./desktop-update.ts";
import {
  deviceSchema,
  notificationsSchema,
  pairingLinkSchema,
  pushTokenSchema,
} from "./devices.ts";
import {
  aiSettingsSchema,
  chooseModelSchema,
  credentialSchema,
  modelsSchema,
  providerInfoSchema,
  sessionInfoSchema,
  sessionOpenedSchema,
  signInCodeSchema,
  signInStepSchema,
} from "./schemas.ts";
import { switchTailscaleSchema, tailscaleStateSchema } from "./tailscale.ts";

const isTrue = Schema.Literal(true);

export const aiProvidersApi = defineApi("/api/ai-provider", {
  GET: endpoint({ data: Schema.Array(providerInfoSchema) }),
});
export const aiSettingsApi = defineApi("/api/ai-settings", {
  GET: endpoint({ data: aiSettingsSchema }),
  PATCH: endpoint({ body: chooseModelSchema, data: chooseModelSchema }),
});
export const modelsApi = defineApi("/api/ai-provider/$provider/models", {
  GET: endpoint({ data: modelsSchema }),
});
export const signInApi = defineApi("/api/ai-provider/$provider/sign-in", {
  GET: endpoint({ data: Schema.Struct({ signedIn: isTrue }) }),
  POST: endpoint({ data: signInStepSchema }),
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
export const signInCodeApi = defineApi("/api/ai-provider/$provider/sign-in-code", {
  POST: endpoint({ body: signInCodeSchema, data: Schema.Struct({ received: isTrue }) }),
});
export const signOutApi = defineApi("/api/ai-provider/$provider/sign-out", {
  POST: endpoint({ data: Schema.Struct({ signedOut: isTrue }) }),
});

export const appsApi = defineApi("/api/apps", {
  GET: endpoint({ data: Schema.Array(appSummarySchema) }),
});
export const appApi = defineApi("/api/apps/$slug", {
  GET: endpoint({ data: appSchema }),
});

export const automationsApi = defineApi("/api/automations", {
  GET: endpoint({ data: Schema.Array(automationRecordSchema) }),
  POST: endpoint({ body: createAutomationSchema, data: automationRecordSchema }),
});
export const automationApi = defineApi("/api/automations/$id", {
  PATCH: endpoint({ body: updateAutomationSchema, data: automationRecordSchema }),
  DELETE: endpoint({ data: Schema.Struct({ deleted: isTrue }) }),
});
export const automationRunsApi = defineApi("/api/automations/$id/runs", {
  GET: endpoint({ data: Schema.Array(automationRunRecordSchema) }),
});

export const chatsApi = defineApi("/api/chats", {
  GET: endpoint({ data: Schema.Array(chatSummarySchema), topics: () => [topics.chats] }),
  POST: endpoint({ body: createChatSchema, data: chatSchema }),
});
export const chatApi = defineApi("/api/chats/$chatId", {
  GET: endpoint({ data: chatSchema, topics: (getParam) => [topics.chat(getParam("chatId"))] }),
  PATCH: endpoint({ body: updateChatSchema, data: updateChatSchema }),
  DELETE: endpoint({ data: Schema.Struct({ deleted: isTrue }) }),
});
export const chatEventsApi = defineApi("/api/chats/$chatId/events", {
  GET: endpoint({ data: notJson }),
});
export const chatImageApi = defineApi("/api/chats/$chatId/images/$imageId", {
  GET: endpoint({ data: notJson }),
});
export const chatMessagesApi = defineApi("/api/chats/$chatId/messages", {
  POST: endpoint({ body: userMessageSchema, data: chatSchema }),
});
export const chatStopApi = defineApi("/api/chats/$chatId/stop", {
  POST: endpoint({ data: Schema.Struct({ stopped: isTrue }) }),
});
export const chatQuestionApi = defineApi("/api/chats/$chatId/questions/$questionId", {
  POST: endpoint({ body: questionReplySchema, data: Schema.Struct({ answered: isTrue }) }),
});
export const toolCallApi = defineApi("/api/chats/$chatId/tool-calls/$callId", {
  POST: endpoint({ body: toolCallDecisionSchema, data: toolCallDecisionSchema }),
});

export const devicesApi = defineApi("/api/devices", {
  GET: endpoint({ data: Schema.Array(deviceSchema) }),
});
export const deviceApi = defineApi("/api/devices/$id", {
  DELETE: endpoint({ data: Schema.Null }),
});
/** Of the phone that asks. */
export const notificationsApi = defineApi("/api/notifications", {
  GET: endpoint({ data: notificationsSchema }),
  PUT: endpoint({ body: pushTokenSchema, data: notificationsSchema }),
  DELETE: endpoint({ data: notificationsSchema }),
});
export const pairingLinksApi = defineApi("/api/pairing-links", {
  POST: endpoint({ data: pairingLinkSchema }),
});
export const pairingLinkApi = defineApi("/api/pairing-links/$id", {
  DELETE: endpoint({ data: Schema.Null }),
});
export const tailscaleApi = defineApi("/api/tailscale", {
  GET: endpoint({ data: Schema.NullOr(tailscaleStateSchema) }),
  PUT: endpoint({ body: switchTailscaleSchema, data: Schema.NullOr(tailscaleStateSchema) }),
});
/** Of the desktop app that runs the server. */
export const desktopUpdateApi = defineApi("/api/desktop-update", {
  GET: endpoint({ data: Schema.NullOr(desktopUpdateSchema) }),
  /** Starts the app again with the update. */
  POST: endpoint({ data: Schema.NullOr(desktopUpdateSchema) }),
});
export const connectApi = defineApi("/api/connect", {
  GET: endpoint({ data: connectStateSchema }),
  PUT: endpoint({ body: switchConnectSchema, data: connectStateSchema }),
});
/** Of the relay, which may require one. */
export const connectAccountApi = defineApi("/api/connect/account", {
  GET: endpoint({ data: accountEmailSchema }),
  POST: endpoint({ data: connectStateSchema }),
  DELETE: endpoint({ data: connectStateSchema }),
});
export const sessionApi = defineApi("/api/session", {
  GET: endpoint({ data: sessionInfoSchema }),
  POST: endpoint({ body: credentialSchema, data: sessionOpenedSchema }),
  DELETE: endpoint({ data: noContent }),
});
export const sessionsApi = defineApi("/api/sessions", {
  DELETE: endpoint({ data: noContent }),
});

export const entitiesApi = defineApi("/api/entities", {
  GET: endpoint({ data: Schema.Array(entityRecordSchema), topics: () => [topics.entities] }),
  POST: endpoint({ body: createEntitySchema, data: entityRecordSchema }),
});
export const rowsApi = defineApi("/api/entities/$entity/rows", {
  GET: endpoint({
    query: listRowsQuerySchema,
    data: Schema.Array(rowRecordSchema),
    topics: (getParam) => [topics.rows(getParam("entity"))],
  }),
  POST: endpoint({ body: insertRowsBodySchema, data: Schema.Array(rowRecordSchema) }),
});
export const rowApi = defineApi("/api/entities/$entity/rows/$rowId", {
  PATCH: endpoint({ body: updateRowBodySchema, data: rowRecordSchema }),
  DELETE: endpoint({ data: rowRecordSchema }),
});
export const linksApi = defineApi("/api/links", {
  GET: endpoint({ data: Schema.Array(linkRecordSchema), topics: () => [topics.entities] }),
});

/** Says which topics have changed, of all that there are. */
export const changesApi = defineApi("/api/changes", {
  GET: endpoint({ data: notJson }),
});

/** Only the AI writes notes. */
export const notesApi = defineApi("/api/notes", {
  GET: endpoint({ data: Schema.Array(noteSchema) }),
});

/** For the page of an app, which may read the rows of every entity and nothing else. */
export const appQueryApi = defineApi("/api/app-query", {
  POST: endpoint({ body: appQuerySchema, data: appQueryAnswerSchema }),
});

export const integrationsApi = defineApi("/api/integrations", {
  GET: endpoint({ data: Schema.Array(integrationRecordSchema) }),
  POST: endpoint({ body: connectMailboxSchema, data: integrationRecordSchema }),
});
export const integrationApi = defineApi("/api/integrations/$id", {
  DELETE: endpoint({ data: integrationRecordSchema }),
});
export const integrationSyncApi = defineApi("/api/integrations/$id/sync", {
  POST: endpoint({ data: Schema.Null }),
});

export const mcpServersApi = defineApi("/api/mcp-servers", {
  GET: endpoint({ data: Schema.Array(mcpServerRecordSchema) }),
  POST: endpoint({ body: addMcpServerSchema, data: mcpSignInStepSchema }),
});
export const mcpServerApi = defineApi("/api/mcp-servers/$id", {
  PATCH: endpoint({ body: renameMcpServerSchema, data: mcpServerRecordSchema }),
  DELETE: endpoint({ data: Schema.Struct({ deleted: isTrue }) }),
});
/** Of one tool. Its name is in the body, because it can have any character. */
export const mcpServerToolsApi = defineApi("/api/mcp-servers/$id/tools", {
  PATCH: endpoint({ body: mcpToolApprovalSchema, data: mcpServerRecordSchema }),
});
export const mcpServerSignInApi = defineApi("/api/mcp-servers/$id/sign-in", {
  POST: endpoint({ data: mcpSignInStepSchema }),
});
/** Connects to all of them, and saves how that went. */
export const mcpCheckApi = defineApi("/api/mcp-check", {
  POST: endpoint({ data: Schema.Struct({ checked: isTrue }) }),
});
/** Of the one sign-in that can be open. `GET` waits until it is over. */
export const mcpSignInApi = defineApi("/api/mcp-sign-in", {
  GET: endpoint({ data: mcpServerRecordSchema }),
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
/** Where the page of the server sends the browser, which has no session. */
export const mcpSignInCallbackApi = defineApi("/api/mcp-sign-in/callback", {
  GET: endpoint({ query: mcpSignInAnswerSchema, data: notJson }),
});
