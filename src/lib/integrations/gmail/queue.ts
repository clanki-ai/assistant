import { env } from "cloudflare:workers";
import { z } from "zod";

/**
 * Payload enqueued for asynchronous Gmail sync. Pub/Sub push delivery has a
 * short ack deadline, so the webhook only enqueues this message and returns
 * immediately; the queue consumer performs the actual (slow) sync.
 */
export const gmailSyncMessageSchema = z.object({
  emailAddress: z.string().trim().min(1),
  historyId: z.string().trim().min(1),
});

export type GmailSyncMessage = z.infer<typeof gmailSyncMessageSchema>;

export async function enqueueGmailSync(message: GmailSyncMessage): Promise<void> {
  await env.GMAIL_SYNC_QUEUE.send(message);
}
