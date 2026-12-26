import * as Schema from "effect/Schema";

import type { JobType } from "../jobs/index.ts";

const automationRunJobSchema = Schema.Struct({
  automationId: Schema.Int,
  eventId: Schema.String,
});

export type AutomationRunJob = typeof automationRunJobSchema.Type;

export const automationRunJob: JobType<AutomationRunJob> = {
  name: "automation-run",
  payload: automationRunJobSchema,
};
