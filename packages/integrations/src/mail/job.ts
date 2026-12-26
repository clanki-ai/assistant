import * as Schema from "effect/Schema";

import { positiveIntSchema } from "@clanki/contracts/schema";
import type { JobType } from "@clanki/engine/jobs";

const mailSyncPayloadSchema = Schema.Struct({ integrationId: positiveIntSchema });

/** Something changed in a mailbox. Doing it twice, or for a mailbox that is gone, is harmless. */
export const mailSyncJob: JobType<typeof mailSyncPayloadSchema.Type> = {
  name: "mail-sync",
  payload: mailSyncPayloadSchema,
};
