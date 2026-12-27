import * as Effect from "effect/Effect";

import { automationApi, automationRunsApi, automationsApi } from "@clanki/contracts/api/endpoints";
import type { UpdateAutomationInput } from "@clanki/contracts/automations/types";

import { defineQuery, forget, invalidate, optimistic, reload, update } from "../cache.ts";
import { request } from "../request.ts";

export const automationsQuery = defineQuery(() => ({
  load: request(automationsApi, "GET"),
}));

/** For what the AI wants to change, so it has to see what the AI changed just before. */
export const automationsForApprovalQuery = defineQuery((_callId: string) => ({
  load: request(automationsApi, "GET"),
  staleAfter: 0,
  refreshEvery: () => "3 seconds",
}));

export const automationRunsQuery = defineQuery((id: number) => ({
  load: request(automationRunsApi, "GET", { params: { id: String(id) } }),
  staleAfter: "15 seconds",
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
