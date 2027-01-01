import { aiProvidersRoute } from "./routes/ai-provider.ts";
import { aiSettingsRoute } from "./routes/ai-settings.ts";
import { checkAnswerRoute } from "./routes/ai-provider/$provider/check.ts";
import { installRoute } from "./routes/ai-provider/$provider/install.ts";
import { usageLimitsRoute } from "./routes/ai-provider/$provider/limits.ts";
import { modelsRoute } from "./routes/ai-provider/$provider/models.ts";
import { signInCodeRoute } from "./routes/ai-provider/$provider/sign-in-code.ts";
import { signInRoute } from "./routes/ai-provider/$provider/sign-in.ts";
import { signOutRoute } from "./routes/ai-provider/$provider/sign-out.ts";
import { appQueryRoute } from "./routes/app-query.ts";
import { appsRoute } from "./routes/apps.ts";
import { appRoute } from "./routes/apps/$slug.ts";
import { automationsRoute } from "./routes/automations.ts";
import { automationRoute } from "./routes/automations/$id.ts";
import { automationRunsRoute } from "./routes/automations/$id/runs.ts";
import { changesRoute } from "./routes/changes.ts";
import { chatRoute } from "./routes/chats/$chatId.ts";
import { chatEventsRoute } from "./routes/chats/$chatId/events.ts";
import { chatImageRoute } from "./routes/chats/$chatId/images/$imageId.ts";
import { chatMessagesRoute } from "./routes/chats/$chatId/messages.ts";
import { chatMessageRoute } from "./routes/chats/$chatId/messages/$messageId.ts";
import { chatTasksRoute } from "./routes/chats/$chatId/tasks.ts";
import { scheduledTasksRoute } from "./routes/scheduled-tasks.ts";
import { scheduledTaskRoute } from "./routes/scheduled-tasks/$taskId.ts";
import { chatQuestionRoute } from "./routes/chats/$chatId/questions/$questionId.ts";
import { toolCallRoute } from "./routes/chats/$chatId/tool-calls/$callId.ts";
import { connectAccountRoute } from "./routes/connect-account.ts";
import { connectRoute } from "./routes/connect.ts";
import { desktopUpdateRoute, lookForUpdateRoute } from "./routes/desktop-update.ts";
import { devicesRoute } from "./routes/devices.ts";
import { deviceRoute } from "./routes/devices/$id.ts";
import { diskSpaceRoute } from "./routes/disk-space.ts";
import { entitiesRoute } from "./routes/entities.ts";
import { rowsRoute } from "./routes/entities/$entity/rows.ts";
import { rowRoute } from "./routes/entities/$entity/rows/$rowId.ts";
import { integrationsRoute } from "./routes/integrations.ts";
import { integrationRoute } from "./routes/integrations/$id.ts";
import { integrationCalendarsRoute } from "./routes/integrations/$id/calendars.ts";
import { integrationSyncRoute } from "./routes/integrations/$id/sync.ts";
import { inviteNeedRoute } from "./routes/invite-need.ts";
import { linksRoute } from "./routes/links.ts";
import { mcpCheckRoute } from "./routes/mcp-check.ts";
import { mcpServersRoute } from "./routes/mcp-servers.ts";
import { mcpServerRoute } from "./routes/mcp-servers/$id.ts";
import { mcpServerSignInRoute } from "./routes/mcp-servers/$id/sign-in.ts";
import { mcpServerToolsRoute } from "./routes/mcp-servers/$id/tools.ts";
import { mcpSignInRoute } from "./routes/mcp-sign-in.ts";
import { mcpSignInCallbackRoute } from "./routes/mcp-sign-in/callback.ts";
import { notesRoute } from "./routes/notes.ts";
import { notificationsRoute } from "./routes/notifications.ts";
import { pairingLinksRoute } from "./routes/pairing-links.ts";
import { pairingLinkRoute } from "./routes/pairing-links/$id.ts";
import { sessionRoute } from "./routes/session.ts";
import { sessionsRoute } from "./routes/sessions.ts";
import { spacesRoute } from "./routes/spaces.ts";
import { spaceRoute } from "./routes/spaces/$id.ts";
import { spaceAppRoute } from "./routes/spaces/$id/apps/$slug.ts";
import { spaceMembersRoute } from "./routes/spaces/$id/members.ts";
import { spaceMemberRoute } from "./routes/spaces/$id/members/$memberId.ts";
import { spaceInviteRoute } from "./routes/spaces/$id/members/$memberId/invite.ts";
import { spaceTableRoute } from "./routes/spaces/$id/tables/$entity.ts";
import { tailscaleRoute } from "./routes/tailscale.ts";
import { threadRoute } from "./routes/thread.ts";
import { errorReportsRoute } from "./routes/error-reports.ts";
import { timeZoneChoicesRoute, timeZoneRoute } from "./routes/time-zone.ts";
import type { ApiRoute } from "./route.ts";

export const routes: ApiRoute[] = [
  aiProvidersRoute,
  aiSettingsRoute,
  modelsRoute,
  usageLimitsRoute,
  checkAnswerRoute,
  installRoute,
  signInCodeRoute,
  signInRoute,
  signOutRoute,
  appQueryRoute,
  appsRoute,
  appRoute,
  automationsRoute,
  automationRoute,
  automationRunsRoute,
  changesRoute,
  chatRoute,
  chatEventsRoute,
  chatImageRoute,
  chatMessagesRoute,
  chatMessageRoute,
  chatTasksRoute,
  scheduledTasksRoute,
  scheduledTaskRoute,
  chatQuestionRoute,
  toolCallRoute,
  connectRoute,
  connectAccountRoute,
  desktopUpdateRoute,
  lookForUpdateRoute,
  devicesRoute,
  deviceRoute,
  diskSpaceRoute,
  entitiesRoute,
  rowsRoute,
  rowRoute,
  integrationsRoute,
  integrationRoute,
  integrationCalendarsRoute,
  integrationSyncRoute,
  linksRoute,
  mcpCheckRoute,
  mcpServersRoute,
  mcpServerRoute,
  mcpServerSignInRoute,
  mcpServerToolsRoute,
  mcpSignInRoute,
  mcpSignInCallbackRoute,
  notesRoute,
  notificationsRoute,
  pairingLinksRoute,
  pairingLinkRoute,
  sessionRoute,
  sessionsRoute,
  spacesRoute,
  spaceRoute,
  spaceTableRoute,
  spaceAppRoute,
  spaceMembersRoute,
  spaceMemberRoute,
  spaceInviteRoute,
  inviteNeedRoute,
  tailscaleRoute,
  threadRoute,
  errorReportsRoute,
  timeZoneRoute,
  timeZoneChoicesRoute,
];
