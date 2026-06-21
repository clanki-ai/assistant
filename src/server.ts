import * as Sentry from "@sentry/cloudflare";
import { wrapFetchWithSentry } from "@sentry/tanstackstart-react";
import handler from "@tanstack/react-start/server-entry";

import { gmailSyncMessageSchema } from "#/lib/integrations/gmail/queue.ts";
import { renewExpiringGmailWatches } from "#/lib/integrations/gmail/watch.ts";
import { handleGmailPushNotification } from "#/lib/integrations/sync.ts";
import { getSentryServerOptions } from "#/lib/sentry/config.ts";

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
      console.error("Gmail sync message failed; will retry", {
        emailAddress: parsed.data.emailAddress,
        historyId: parsed.data.historyId,
        attempts: message.attempts,
        error,
      });
      message.retry();
    }
  }
}

// @ts-expect-error - TanStack Start ServerEntry types differ from Sentry's wrapper
const instrumentedHandler = wrapFetchWithSentry(handler);

export default Sentry.withSentry((env) => getSentryServerOptions(env) ?? { enabled: false }, {
  fetch: instrumentedHandler.fetch,
  async scheduled(_controller: ScheduledController, _env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(renewExpiringGmailWatches());
  },
  async queue(batch: MessageBatch, _env: Env, _ctx: ExecutionContext) {
    await consumeGmailSyncBatch(batch);
  },
});
