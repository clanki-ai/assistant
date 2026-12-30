import { makeAutomationsLayer } from "@clanki/engine/automations";
import { JobPostponed } from "@clanki/engine/jobs";
import * as Effect from "effect/Effect";

import { generateStructured } from "#/lib/ai/generate.ts";
import { NoRoomForTask, startThreadTask, type TurnServices } from "#/lib/chats/index.ts";
import { sendAutomationNotification } from "#/lib/notifications.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const automationsLayer = makeAutomationsLayer<TurnServices>({
  generate: generateStructured,
  sendNotification: sendAutomationNotification,
  startTask: ({ userId, modelChoice, ...task }) =>
    startThreadTask(userId, modelChoice, {
      ...task,
      id: crypto.randomUUID(),
      callId: null,
    }).pipe(
      Effect.mapError((error) =>
        error instanceof NoRoomForTask ? new JobPostponed(error.message) : error,
      ),
    ),
  onError: captureUnexpectedError,
});
