import { z } from "zod";

import type { JobType } from "../jobs/index.ts";

const automationRunJobSchema = z.object({
  automationId: z.number().int(),
  eventId: z.string(),
});

export type AutomationRunJob = z.infer<typeof automationRunJobSchema>;

export const automationRunJob: JobType<AutomationRunJob> = {
  name: "automation-run",
  payload: automationRunJobSchema,
};
