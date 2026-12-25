import { z } from "zod";

import { getDb } from "#/db/index.ts";
import { enqueueJob, type JobType } from "#/jobs/index.ts";

const gmailSyncMessageSchema = z.object({
  emailAddress: z.string().trim().min(1),
  historyId: z.string().trim().min(1),
});

export type GmailSyncMessage = z.infer<typeof gmailSyncMessageSchema>;

/**
 * Pub/Sub push delivery has a short ack deadline, so the webhook only stores
 * this job and returns. The job runner performs the actual (slow) sync.
 */
export const gmailSyncJob: JobType<GmailSyncMessage> = {
  name: "gmail-sync",
  payload: gmailSyncMessageSchema,
};

export async function enqueueGmailSync(message: GmailSyncMessage): Promise<void> {
  await enqueueJob(getDb(), gmailSyncJob, message);
}
