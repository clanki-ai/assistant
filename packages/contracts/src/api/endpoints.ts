import * as Schema from "effect/Schema";

import {
  automationRecordSchema,
  automationRunRecordSchema,
  createAutomationSchema,
  updateAutomationSchema,
} from "../automations/types.ts";
import {
  chatSchema,
  chatSummarySchema,
  toolCallDecisionSchema,
  userMessageSchema,
} from "../chats/types.ts";
import { connectMailboxSchema } from "../integrations/mail/types.ts";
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
import { accountEmailSchema } from "../connect/account.ts";
import { connectStateSchema, switchConnectSchema } from "./connect.ts";
import { defineApi, endpoint, noContent, notJson } from "./contract.ts";
import {
  deviceSchema,
  notificationsSchema,
  pairingLinkSchema,
  phoneAccessSchema,
  pushTokenSchema,
  savePhoneAddressSchema,
} from "./devices.ts";
import {
  chooseModelSchema,
  chooseProviderSchema,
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
  PATCH: endpoint({ body: chooseProviderSchema, data: chooseProviderSchema }),
});
export const modelsApi = defineApi("/api/ai-provider/$provider/models", {
  GET: endpoint({ data: modelsSchema }),
  PATCH: endpoint({ body: chooseModelSchema, data: chooseModelSchema }),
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
  GET: endpoint({ data: Schema.Array(chatSummarySchema) }),
  POST: endpoint({ body: userMessageSchema, data: chatSchema }),
});
export const chatApi = defineApi("/api/chats/$chatId", {
  GET: endpoint({ data: chatSchema }),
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
export const phoneAddressApi = defineApi("/api/phone-address", {
  GET: endpoint({ data: phoneAccessSchema }),
  PUT: endpoint({ body: savePhoneAddressSchema, data: phoneAccessSchema }),
});
export const tailscaleApi = defineApi("/api/tailscale", {
  GET: endpoint({ data: Schema.NullOr(tailscaleStateSchema) }),
  PUT: endpoint({ body: switchTailscaleSchema, data: Schema.NullOr(tailscaleStateSchema) }),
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
  GET: endpoint({ data: Schema.Array(entityRecordSchema) }),
  POST: endpoint({ body: createEntitySchema, data: entityRecordSchema }),
});
export const rowsApi = defineApi("/api/entities/$entity/rows", {
  GET: endpoint({ query: listRowsQuerySchema, data: Schema.Array(rowRecordSchema) }),
  POST: endpoint({ body: insertRowsBodySchema, data: Schema.Array(rowRecordSchema) }),
});
export const rowApi = defineApi("/api/entities/$entity/rows/$rowId", {
  PATCH: endpoint({ body: updateRowBodySchema, data: rowRecordSchema }),
  DELETE: endpoint({ data: rowRecordSchema }),
});
export const linksApi = defineApi("/api/links", {
  GET: endpoint({ data: Schema.Array(linkRecordSchema) }),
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
