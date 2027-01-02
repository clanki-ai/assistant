import { Automations } from "@clanki/engine/automations";

import { generateStructured } from "#/lib/ai/generate.ts";
import { startTask, type TurnServices } from "#/lib/chats/index.ts";
import { sendAutomationNotification } from "#/lib/notifications.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { useWebsite } from "#/lib/use-website.ts";

export const automationsLayer = Automations.layer<TurnServices>({
  generate: generateStructured,
  sendNotification: sendAutomationNotification,
  startTask,
  useWebsite,
  onError: captureUnexpectedError,
});
