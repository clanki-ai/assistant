import { apiRequest } from "#/lib/api/client.ts";

import type { UpdateAutomationInput } from "@clanki/contracts/automations/types";
import { automationApi, automationRunsApi, automationsApi } from "@clanki/contracts/api/endpoints";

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

// Each fetch copies its list, because TanStack DB takes only arrays that may change.
async function fetchAutomationRuns(automationId: number) {
  const params = { id: String(automationId) };
  return [...(await apiRequest(automationRunsApi, "GET", { params }))];
}

export function automationsQueryOptions() {
  return {
    queryKey: automationsQueryKey,
    queryFn: fetchAutomations,
    staleTime: automationsStaleTimeMs,
  };
}

async function fetchAutomations() {
  return [...(await apiRequest(automationsApi, "GET"))];
}

export function patchAutomation(id: number, input: UpdateAutomationInput) {
  return apiRequest(automationApi, "PATCH", { params: { id: String(id) }, body: input });
}

export function removeAutomation(id: number) {
  return apiRequest(automationApi, "DELETE", { params: { id: String(id) } });
}
