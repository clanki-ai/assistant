import * as Sentry from "@sentry/cloudflare";
import handler from "@tanstack/react-start/server-entry";

import { AutomationRunWorkflow } from "#/lib/automations/workflow.ts";
import { gmailSyncMessageSchema } from "#/lib/integrations/gmail/queue.ts";
import { renewExpiringGmailWatches } from "#/lib/integrations/gmail/watch.ts";
import { handleGmailPushNotification } from "#/lib/integrations/sync.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { getSentryServerOptions } from "#/lib/sentry/config.ts";

const GMAIL_SYNC_MAX_RETRIES = 5;

export { AutomationRunWorkflow };

async function consumeGmailSyncBatch(batch: MessageBatch): Promise<void> {
  for (const message of batch.messages) {
    const parsed = gmailSyncMessageSchema.safeParse(message.body);
    if (!parsed.success) {
      console.error("Discarding malformed Gmail sync message", { id: message.id });
      message.ack();
      continue;
    }

    try {
      const result = await handleGmailPushNotification(parsed.data);
      console.info("Gmail sync message processed", {
        emailAddress: parsed.data.emailAddress,
        historyId: parsed.data.historyId,
        attempts: message.attempts,
        result,
      });
      message.ack();
    } catch (error) {
      const context = {
        emailAddress: parsed.data.emailAddress,
        historyId: parsed.data.historyId,
        attempts: message.attempts,
      };

      if (message.attempts >= GMAIL_SYNC_MAX_RETRIES) {
        captureUnexpectedError(error, {
          ...context,
          source: "gmail_sync_queue",
        });
        message.ack();
      } else {
        console.error("Gmail sync message failed; will retry", { ...context, error });
        message.retry();
      }
    }
  }
}

export default Sentry.withSentry(() => getSentryServerOptions(), {
  fetch(request, _env, _ctx) {
    return handler.fetch(request);
  },
  async scheduled(_controller: ScheduledController, _env: Env, _ctx: ExecutionContext) {
    await renewExpiringGmailWatches();
  },
  async queue(batch: MessageBatch, _env: Env, _ctx: ExecutionContext) {
    await consumeGmailSyncBatch(batch);
  },
});
