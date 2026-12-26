import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import {
  automationRecordSchema,
  automationRunStatusSchema,
  updateAutomationSchema,
  type UpdateAutomationInput,
} from "@clanki/contracts/automations/types";

export const automationsQueryKey = ["automations"] as const;

const AUTOMATION_RUNS_STALE_TIME_MS = 15_000;

export const automationRunRecordSchema = z.object({
  id: z.number(),
  automationId: z.number(),
  eventId: z.string(),
  workflowInstanceId: z.string().nullable(),
  status: automationRunStatusSchema,
  definitionSnapshot: z.unknown(),
  triggerSnapshot: z.unknown(),
  stepResults: z.unknown(),
  error: z.string().nullable(),
  startedAt: z.coerce.date().nullable(),
  finishedAt: z.coerce.date().nullable(),
});

export function automationRunsQueryKey(automationId: number) {
  return ["automation-runs", automationId] as const;
}

export function automationRunsQueryOptions(automationId: number) {
  return {
    queryKey: automationRunsQueryKey(automationId),
    queryFn: () => fetchAutomationRuns(automationId),
    staleTime: AUTOMATION_RUNS_STALE_TIME_MS,
  };
}

export function fetchAutomationRuns(automationId: number) {
  return apiRequest(`/api/automations/${automationId}/runs`, z.array(automationRunRecordSchema));
}

export function automationsQueryOptions() {
  return {
    queryKey: automationsQueryKey,
    queryFn: fetchAutomations,
  };
}

export function fetchAutomations() {
  return apiRequest("/api/automations", z.array(automationRecordSchema));
}

export function patchAutomation(id: number, input: UpdateAutomationInput) {
  return apiRequest(`/api/automations/${id}`, automationRecordSchema, {
    method: "PATCH",
    body: JSON.stringify(updateAutomationSchema.parse(input)),
  });
}

export function removeAutomation(id: number) {
  return apiRequest(`/api/automations/${id}`, z.object({ deleted: z.literal(true) }), {
    method: "DELETE",
  });
}
