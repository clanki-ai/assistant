import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import { loadAutomations } from "./explore.functions.ts";
import {
  automationRecordSchema,
  updateAutomationSchema,
  type UpdateAutomationInput,
} from "./types.ts";

export const automationsQueryKey = ["automations"] as const;

export const automationsStaleTimeMs = 30_000;

export function automationsQueryOptions() {
  return {
    queryKey: automationsQueryKey,
    queryFn: fetchAutomations,
    staleTime: automationsStaleTimeMs,
  };
}

export function fetchAutomations() {
  return loadAutomations().then((records) => z.array(automationRecordSchema).parse(records));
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
