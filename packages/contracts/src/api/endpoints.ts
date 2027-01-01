import * as Schema from "effect/Schema";

import { appQueryAnswerSchema, appQueryRequestSchema } from "../apps/query.ts";
import { appSchema, appSummarySchema } from "../apps/types.ts";
import {
  automationRecordSchema,
  automationRunSummarySchema,
  listAutomationRunsQuerySchema,
  createAutomationSchema,
  updateAutomationSchema,
} from "../automations/types.ts";
import { questionReplySchema } from "../chats/questions.ts";
import { scheduledTaskSchema, taskSchema } from "../chats/tasks.ts";
import {
  chatSchema,
  latestMessagesQuerySchema,
  messagePageSchema,
  newMessagesQuerySchema,
  olderMessagesQuerySchema,
  toolCallDecisionSchema,
  threadMessageSchema,
  threadSchema,
  updateChatSchema,
  userMessageSchema,
} from "../chats/types.ts";
import {
  chooseCalendarSchema,
  connectIcloudSchema,
  icloudCalendarSchema,
} from "../integrations/icloud.ts";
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
import { inviteNeedSchema, inviteSchema, spaceNameSchema, spaceSchema } from "../spaces/types.ts";
import { accountEmailSchema } from "../connect/account.ts";
import { connectStateSchema, switchConnectSchema } from "./connect.ts";
import { unionBy } from "../schema.ts";
import { topics } from "../topics.ts";
import { defineApi, endpoint, noContent, notJson, readEndpoint } from "./contract.ts";
import { desktopUpdateSchema, switchAutomaticUpdatesSchema } from "./desktop-update.ts";
import {
  deviceSchema,
  notificationsSchema,
  pairingLinkSchema,
  pushTokenSchema,
} from "./devices.ts";
import { diskSpaceSchema } from "./disk-space.ts";
import {
  errorReportSchema,
  errorReportsSchema,
  switchErrorReportsSchema,
} from "./error-reports.ts";
import {
  aiProblemSchema,
  aiSettingsSchema,
  chooseModelSchema,
  credentialSchema,
  modelsSchema,
  providerInfoSchema,
  sessionInfoSchema,
  sessionOpenedSchema,
  signInCodeSchema,
  signInStepSchema,
  usageLimitsSchema,
  startSignInSchema,
} from "./schemas.ts";
import { switchTailscaleSchema, tailscaleStateSchema } from "./tailscale.ts";
import { chooseTimeZoneSchema, timeZoneSchema } from "./time-zone.ts";

const isTrue = Schema.Literal(true);

// `topics` is "none" for a stream or a file, and where a comment says why.

/** Kept by the vendors. Asking starts their programs, so not each time that an app connects again. */
export const aiProvidersApi = defineApi("/api/ai-provider", {
  GET: readEndpoint({ data: Schema.Array(providerInfoSchema), topics: "none" }),
});
export const aiSettingsApi = defineApi("/api/ai-settings", {
  GET: readEndpoint({ data: aiSettingsSchema, topics: () => [topics.aiSettings] }),
  PATCH: endpoint({ body: chooseModelSchema, data: chooseModelSchema }),
});
export const timeZoneApi = defineApi("/api/time-zone", {
  GET: readEndpoint({ data: timeZoneSchema, topics: () => [topics.timeZone] }),
  PUT: endpoint({ body: chooseTimeZoneSchema, data: timeZoneSchema }),
});
/** The names that the server knows, which only change with its version of Node. */
export const timeZoneChoicesApi = defineApi("/api/time-zone/choices", {
  GET: readEndpoint({ data: Schema.Array(Schema.String), topics: "none" }),
});
export const errorReportsApi = defineApi("/api/error-reports", {
  GET: readEndpoint({ data: errorReportsSchema, topics: () => [topics.errorReports] }),
  PUT: endpoint({ body: switchErrorReportsSchema, data: errorReportsSchema }),
  /** An error of the web app, which the server passes on. */
  POST: endpoint({ body: errorReportSchema, data: Schema.Null }),
});
/** Of the vendor. */
export const modelsApi = defineApi("/api/ai-provider/$provider/models", {
  GET: readEndpoint({ data: modelsSchema, topics: "none" }),
});
/** Of the vendor, and used by its other programs too. */
export const usageLimitsApi = defineApi("/api/ai-provider/$provider/limits", {
  GET: readEndpoint({ data: usageLimitsSchema, topics: "none" }),
});
/** Of the program that an AI needs. `GET` waits until it is over. */
export const installApi = defineApi("/api/ai-provider/$provider/install", {
  GET: readEndpoint({ data: Schema.Struct({ installed: isTrue }), topics: "none" }),
  POST: endpoint({ data: Schema.Struct({ started: isTrue }) }),
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
/** `GET` waits until the sign-in is over. */
export const signInApi = defineApi("/api/ai-provider/$provider/sign-in", {
  GET: readEndpoint({ data: Schema.Struct({ signedIn: isTrue }), topics: "none" }),
  POST: endpoint({ body: startSignInSchema, data: signInStepSchema }),
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
export const signInCodeApi = defineApi("/api/ai-provider/$provider/sign-in-code", {
  POST: endpoint({ body: signInCodeSchema, data: Schema.Struct({ received: isTrue }) }),
});
/** Sends the AI a short message, which uses a little of the plan. `problem` is why it did not answer. */
export const checkAnswerApi = defineApi("/api/ai-provider/$provider/check", {
  POST: endpoint({ data: Schema.Struct({ problem: Schema.NullOr(aiProblemSchema) }) }),
});
export const signOutApi = defineApi("/api/ai-provider/$provider/sign-out", {
  POST: endpoint({ data: Schema.Struct({ signedOut: isTrue }) }),
});

export const appsApi = defineApi("/api/apps", {
  GET: readEndpoint({ data: Schema.Array(appSummarySchema), topics: () => [topics.apps] }),
});
export const appApi = defineApi("/api/apps/$slug", {
  GET: readEndpoint({ data: appSchema, topics: (getParam) => [topics.app(getParam("slug"))] }),
});

export const automationsApi = defineApi("/api/automations", {
  GET: readEndpoint({
    data: Schema.Array(automationRecordSchema),
    topics: () => [topics.automations],
  }),
  POST: endpoint({ body: createAutomationSchema, data: automationRecordSchema }),
});
export const automationApi = defineApi(
  "/api/automations/$id",
  {
    PATCH: endpoint({ body: updateAutomationSchema, data: automationRecordSchema }),
    DELETE: endpoint({ data: Schema.Struct({ deleted: isTrue }) }),
  },
  { id: "automation id" },
);
export const automationRunsApi = defineApi(
  "/api/automations/$id/runs",
  {
    GET: readEndpoint({
      query: listAutomationRunsQuerySchema,
      data: Schema.Array(automationRunSummarySchema),
      topics: (getParam) => [topics.automationRuns(getParam("id"))],
    }),
  },
  { id: "automation id" },
);

/** Everything below `/api/chats` is about the thread or one of its tasks. */
export const threadApi = defineApi("/api/thread", {
  GET: readEndpoint({ data: threadSchema, topics: () => [topics.thread] }),
  /** The first message makes the thread. */
  POST: endpoint({ body: threadMessageSchema, data: chatSchema }),
  /** The next message then makes a new one. */
  DELETE: endpoint({ data: Schema.Struct({ ended: isTrue }) }),
});
export const chatApi = defineApi("/api/chats/$chatId", {
  GET: readEndpoint({
    query: latestMessagesQuerySchema,
    data: chatSchema,
    topics: (getParam) => [topics.chat(getParam("chatId"))],
  }),
  PATCH: endpoint({ body: updateChatSchema, data: updateChatSchema }),
});
export const chatEventsApi = defineApi("/api/chats/$chatId/events", {
  GET: readEndpoint({ query: newMessagesQuerySchema, data: notJson, topics: "none" }),
});
export const chatImageApi = defineApi("/api/chats/$chatId/images/$imageId", {
  GET: readEndpoint({ data: notJson, topics: "none" }),
});
export const chatMessagesApi = defineApi("/api/chats/$chatId/messages", {
  /** Older ones stay as they are, so no topic tells about them. */
  GET: readEndpoint({ query: olderMessagesQuerySchema, data: messagePageSchema, topics: "none" }),
  POST: endpoint({ query: newMessagesQuerySchema, body: userMessageSchema, data: chatSchema }),
});
/** Only for a message that still waits. */
export const chatMessageApi = defineApi(
  "/api/chats/$chatId/messages/$messageId",
  {
    DELETE: endpoint({ data: Schema.Struct({ removed: isTrue }) }),
  },
  { messageId: "message id" },
);
export const chatTasksApi = defineApi("/api/chats/$chatId/tasks", {
  GET: readEndpoint({
    data: Schema.Array(taskSchema),
    topics: (getParam) => [topics.tasks(getParam("chatId"))],
  }),
});
/** Not below a chat, because they stay when the user starts a new thread. */
export const scheduledTasksApi = defineApi("/api/scheduled-tasks", {
  GET: readEndpoint({
    data: Schema.Array(scheduledTaskSchema),
    topics: () => [topics.scheduledTasks],
  }),
});
export const scheduledTaskApi = defineApi("/api/scheduled-tasks/$taskId", {
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
export const chatQuestionApi = defineApi("/api/chats/$chatId/questions/$questionId", {
  POST: endpoint({ body: questionReplySchema, data: Schema.Struct({ answered: isTrue }) }),
});
export const toolCallApi = defineApi("/api/chats/$chatId/tool-calls/$callId", {
  POST: endpoint({ body: toolCallDecisionSchema, data: toolCallDecisionSchema }),
});

export const devicesApi = defineApi("/api/devices", {
  GET: readEndpoint({ data: Schema.Array(deviceSchema), topics: () => [topics.devices] }),
});
export const deviceApi = defineApi("/api/devices/$id", {
  DELETE: endpoint({ data: Schema.Null }),
});
/** Of the phone that asks, and that changes it. */
export const notificationsApi = defineApi("/api/notifications", {
  GET: readEndpoint({ data: notificationsSchema, topics: "none" }),
  PUT: endpoint({ body: pushTokenSchema, data: notificationsSchema }),
  DELETE: endpoint({ data: notificationsSchema }),
});
export const pairingLinksApi = defineApi("/api/pairing-links", {
  POST: endpoint({ data: pairingLinkSchema }),
});
export const pairingLinkApi = defineApi("/api/pairing-links/$id", {
  DELETE: endpoint({ data: Schema.Null }),
});
/** The state is that of Tailscale itself, which `GET` starts when the switch is on. */
export const tailscaleApi = defineApi("/api/tailscale", {
  GET: readEndpoint({ data: Schema.NullOr(tailscaleStateSchema), topics: "none" }),
  PUT: endpoint({ body: switchTailscaleSchema, data: Schema.NullOr(tailscaleStateSchema) }),
});
/** Of the launcher that runs the server, which does not tell it about an update. */
export const desktopUpdateApi = defineApi("/api/desktop-update", {
  GET: readEndpoint({ data: Schema.NullOr(desktopUpdateSchema), topics: "none" }),
  /** Starts the app again with the update. */
  POST: endpoint({ data: Schema.NullOr(desktopUpdateSchema) }),
  PUT: endpoint({ body: switchAutomaticUpdatesSchema, data: Schema.NullOr(desktopUpdateSchema) }),
});
/** Looks for a newer version now. The answer comes before the result, with `isLooking`. */
export const lookForUpdateApi = defineApi("/api/desktop-update/look", {
  POST: endpoint({ data: Schema.NullOr(desktopUpdateSchema) }),
});
export const diskSpaceApi = defineApi("/api/disk-space", {
  GET: readEndpoint({ data: diskSpaceSchema, topics: "none" }),
});
export const connectApi = defineApi("/api/connect", {
  GET: readEndpoint({ data: connectStateSchema, topics: () => [topics.connect] }),
  PUT: endpoint({ body: switchConnectSchema, data: connectStateSchema }),
});
/** Of the relay, which may require one. The account service keeps the email address. */
export const connectAccountApi = defineApi("/api/connect/account", {
  GET: readEndpoint({ data: accountEmailSchema, topics: "none" }),
  POST: endpoint({ data: connectStateSchema }),
  DELETE: endpoint({ data: connectStateSchema }),
});
/** What a session is stays the same until it ends, which every request finds out. */
export const sessionApi = defineApi("/api/session", {
  GET: readEndpoint({ data: sessionInfoSchema, topics: "none" }),
  POST: endpoint({ body: credentialSchema, data: sessionOpenedSchema }),
  DELETE: endpoint({ data: noContent }),
});
export const sessionsApi = defineApi("/api/sessions", {
  DELETE: endpoint({ data: noContent }),
});

export const entitiesApi = defineApi("/api/entities", {
  GET: readEndpoint({ data: Schema.Array(entityRecordSchema), topics: () => [topics.entities] }),
  POST: endpoint({ body: createEntitySchema, data: entityRecordSchema }),
});
export const rowsApi = defineApi("/api/entities/$entity/rows", {
  GET: readEndpoint({
    query: listRowsQuerySchema,
    data: Schema.Array(rowRecordSchema),
    topics: (getParam) => [topics.rows(getParam("entity"))],
  }),
  POST: endpoint({ body: insertRowsBodySchema, data: Schema.Array(rowRecordSchema) }),
});
export const rowApi = defineApi(
  "/api/entities/$entity/rows/$rowId",
  {
    PATCH: endpoint({ body: updateRowBodySchema, data: rowRecordSchema }),
    DELETE: endpoint({ data: rowRecordSchema }),
  },
  { rowId: "row id" },
);
export const linksApi = defineApi("/api/links", {
  GET: readEndpoint({ data: Schema.Array(linkRecordSchema), topics: () => [topics.entities] }),
});

/** Those that change a space answer with all of them, because a table or app can come from another one. */
export const spacesApi = defineApi("/api/spaces", {
  GET: readEndpoint({
    data: Schema.Array(spaceSchema),
    // Apps for their names, and devices for when a member was last there.
    topics: () => [topics.spaces, topics.apps, topics.devices],
  }),
  POST: endpoint({ body: spaceNameSchema, data: spaceSchema }),
});
export const spaceApi = defineApi("/api/spaces/$id", {
  PATCH: endpoint({ body: spaceNameSchema, data: Schema.Array(spaceSchema) }),
  /** Its tables and apps stay, and only the owner can see them then. */
  DELETE: endpoint({ data: Schema.Array(spaceSchema) }),
});
/** `PUT` takes it out of the space that it was in. */
export const spaceTableApi = defineApi("/api/spaces/$id/tables/$entity", {
  PUT: endpoint({ data: Schema.Array(spaceSchema) }),
  DELETE: endpoint({ data: Schema.Array(spaceSchema) }),
});
export const spaceAppApi = defineApi("/api/spaces/$id/apps/$slug", {
  PUT: endpoint({ data: Schema.Array(spaceSchema) }),
  DELETE: endpoint({ data: Schema.Array(spaceSchema) }),
});
export const spaceMembersApi = defineApi("/api/spaces/$id/members", {
  POST: endpoint({ body: spaceNameSchema, data: inviteSchema }),
});
export const spaceMemberApi = defineApi("/api/spaces/$id/members/$memberId", {
  DELETE: endpoint({ data: Schema.Array(spaceSchema) }),
});
/** Makes a new link for a member. The one before, if nobody used it, then works no more. */
export const spaceInviteApi = defineApi("/api/spaces/$id/members/$memberId/invite", {
  POST: endpoint({ data: inviteSchema }),
});
/** For every device of the owner, while only the desktop app may see and change Connect itself. */
export const inviteNeedApi = defineApi("/api/invite-need", {
  GET: readEndpoint({ data: inviteNeedSchema, topics: () => [topics.connect] }),
});

/** Says which topics have changed. A guest hears only of what is in their space. */
export const changesApi = defineApi("/api/changes", {
  GET: readEndpoint({ data: notJson, topics: "none" }),
});

/** Only the AI writes notes. */
export const notesApi = defineApi("/api/notes", {
  GET: readEndpoint({ data: Schema.Array(noteSchema), topics: () => [topics.notes] }),
});

/** For the page of an app, which may read the tables that the owner approved, and for a guest only those in the space. */
export const appQueryApi = defineApi("/api/app-query", {
  POST: endpoint({ body: appQueryRequestSchema, data: appQueryAnswerSchema }),
});

export const integrationsApi = defineApi("/api/integrations", {
  GET: readEndpoint({
    data: Schema.Array(integrationRecordSchema),
    topics: () => [topics.integrations],
  }),
  POST: endpoint({
    body: unionBy("type", [connectMailboxSchema, connectIcloudSchema]),
    data: integrationRecordSchema,
  }),
});
export const integrationApi = defineApi(
  "/api/integrations/$id",
  {
    DELETE: endpoint({ data: integrationRecordSchema }),
  },
  { id: "integration id" },
);
export const integrationSyncApi = defineApi(
  "/api/integrations/$id/sync",
  {
    POST: endpoint({ data: Schema.Null }),
  },
  { id: "integration id" },
);

/** Which calendars of iCloud there are, and which of them the user wants. */
export const integrationCalendarsApi = defineApi(
  "/api/integrations/$id/calendars",
  {
    GET: readEndpoint({
      data: Schema.Array(icloudCalendarSchema),
      topics: () => [topics.integrations],
    }),
    PATCH: endpoint({ body: chooseCalendarSchema, data: Schema.Array(icloudCalendarSchema) }),
  },
  { id: "integration id" },
);

export const mcpServersApi = defineApi("/api/mcp-servers", {
  GET: readEndpoint({
    data: Schema.Array(mcpServerRecordSchema),
    topics: () => [topics.mcpServers],
  }),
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
/** Of the one sign-in that can be open. `GET` waits until it is over, and `POST` ends one of another device. */
export const mcpSignInApi = defineApi("/api/mcp-sign-in", {
  GET: readEndpoint({ data: mcpServerRecordSchema, topics: "none" }),
  POST: endpoint({ body: mcpSignInAnswerSchema, data: mcpServerRecordSchema }),
  DELETE: endpoint({ data: Schema.Struct({ cancelled: isTrue }) }),
});
/** Where the page of the server sends the browser, which has no session. */
export const mcpSignInCallbackApi = defineApi("/api/mcp-sign-in/callback", {
  GET: readEndpoint({ query: mcpSignInAnswerSchema, data: notJson, topics: "none" }),
});
