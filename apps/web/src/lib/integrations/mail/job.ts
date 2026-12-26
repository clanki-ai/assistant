import { z } from "zod";

import type { JobType } from "@clanki/engine/jobs";

const mailSyncPayloadSchema = z.object({ integrationId: z.number().int().positive() });

/** Something changed in a mailbox. Doing it twice, or for a mailbox that is gone, is harmless. */
export const mailSyncJob: JobType<z.infer<typeof mailSyncPayloadSchema>> = {
  name: "mail-sync",
  payload: mailSyncPayloadSchema,
};
