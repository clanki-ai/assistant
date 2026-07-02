import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import {
  automationRecordSchema,
  automationRunRecordSchema,
  updateAutomationSchema,
  type UpdateAutomationInput,
} from "./types.ts";

export { automationRunRecordSchema } from "./types.ts";

export const automationsQueryKey = ["automations"] as const;

export const automationsStaleTimeMs = 30_000;

export const automationRunsStaleTimeMs = 15_000;

export function automationRunsQueryKey(automationId: number) {
  return ["automation-runs", automationId] as const;
}

export function automationRunsQueryOptions(automationId: number) {
  return {
    queryKey: automationRunsQueryKey(automationId),
    queryFn: () => fetchAutomationRuns(automationId),
    staleTime: automationRunsStaleTimeMs,
  };
}

export function fetchAutomationRuns(automationId: number) {
  return apiRequest(`/api/automations/${automationId}/runs`, z.array(automationRunRecordSchema));
}

export function automationsQueryOptions() {
  return {
    queryKey: automationsQueryKey,
    queryFn: fetchAutomations,
    staleTime: automationsStaleTimeMs,
  };
}

export function fetchAutomations() {
  return apiRequest("/api/automations", z.array(automationRecordSchema));
}

export function patchAutomation(id: number, input: UpdateAutomationInput) {
  const parsed = updateAutomationSchema.parse(input);
  return apiRequest(`/api/automations/${id}`, automationRecordSchema, {
    method: "PATCH",
    body: JSON.stringify(parsed),
  });
}

export function removeAutomation(id: number) {
  return apiRequest(`/api/automations/${id}`, z.object({ deleted: z.literal(true) }), {
    method: "DELETE",
  });
}
