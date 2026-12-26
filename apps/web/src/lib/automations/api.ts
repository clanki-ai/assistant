import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import {
  automationRecordSchema,
  automationRunRecordSchema,
  type UpdateAutomationInput,
} from "@clanki/contracts/automations/types";

export const automationsQueryKey = ["automations"] as const;

const automationsStaleTimeMs = 30_000;

const automationRunsStaleTimeMs = 15_000;

function automationRunsQueryKey(automationId: number) {
  return ["automation-runs", automationId] as const;
}

export function automationRunsQueryOptions(automationId: number) {
  return {
    queryKey: automationRunsQueryKey(automationId),
    queryFn: () => fetchAutomationRuns(automationId),
    staleTime: automationRunsStaleTimeMs,
  };
}

function fetchAutomationRuns(automationId: number) {
  return apiRequest(`/api/automations/${automationId}/runs`, z.array(automationRunRecordSchema));
}

export function automationsQueryOptions() {
  return {
    queryKey: automationsQueryKey,
    queryFn: fetchAutomations,
    staleTime: automationsStaleTimeMs,
  };
}

function fetchAutomations() {
  return apiRequest("/api/automations", z.array(automationRecordSchema));
}

export function patchAutomation(id: number, input: UpdateAutomationInput) {
  return apiRequest(`/api/automations/${id}`, automationRecordSchema, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function removeAutomation(id: number) {
  return apiRequest(`/api/automations/${id}`, z.object({ deleted: z.literal(true) }), {
    method: "DELETE",
  });
}
