import * as Effect from "effect/Effect";

import { automationApi, automationRunsApi, automationsApi } from "@clanki/contracts/api/endpoints";
import type {
  AutomationRunStatus,
  UpdateAutomationInput,
} from "@clanki/contracts/automations/types";

import { defineQuery, forget, invalidate, optimistic, reload, update } from "../cache.ts";
import { request } from "../request.ts";

export const automationsQuery = defineQuery(() => ({
  load: request(automationsApi, "GET"),
}));

/** For what the AI wants to change. Never begins with an older list, from before the call. */
export const automationsForApprovalQuery = defineQuery((_callId: string) => ({
  load: request(automationsApi, "GET"),
  staleAfter: 0,
}));

export const AUTOMATION_RUN_LABELS: Record<AutomationRunStatus, string> = {
  pending: "Waiting to start",
  running: "Running",
  success: "Succeeded",
  failed: "Failed",
};

export const automationRunsQuery = defineQuery((id: number) => ({
  load: request(automationRunsApi, "GET", { params: { id: String(id) } }),
}));

export const refreshAutomations = invalidate(automationsQuery());

export const reloadAutomations = reload(automationsQuery());

export const reloadAutomationRuns = (id: number) => reload(automationRunsQuery(id));

export const updateAutomation = ({ id, input }: { id: number; input: UpdateAutomationInput }) =>
  optimistic(
    automationsQuery(),
    (automations) =>
      automations.map((automation) =>
        automation.id === id ? { ...automation, ...input } : automation,
      ),
    request(automationApi, "PATCH", { params: { id: String(id) }, body: input }).pipe(
      Effect.tap(() => refreshAutomations),
    ),
  );

export const deleteAutomation = Effect.fnUntraced(function* (id: number) {
  yield* request(automationApi, "DELETE", { params: { id: String(id) } });
  yield* forget(automationRunsQuery(id));
  yield* update(automationsQuery(), (automations) =>
    automations.filter((automation) => automation.id !== id),
  );
  yield* refreshAutomations;
});
