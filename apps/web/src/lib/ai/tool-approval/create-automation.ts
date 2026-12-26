import { createAutomationSchema } from "@clanki/contracts/automations/types";
import { parseOrNull } from "@clanki/contracts/parse";

import type { CreateAutomationApprovalDetails } from "./types.ts";

export function parseCreateAutomationApprovalDetails(
  input: unknown,
): CreateAutomationApprovalDetails | null {
  const parsed = parseOrNull(createAutomationSchema, input);
  if (!parsed) {
    return null;
  }

  const { name, enabled, definition } = parsed;
  return {
    kind: "create_automation",
    name,
    enabled,
    triggerType: definition.trigger.type,
    triggerEntity: definition.trigger.entity,
    stepCount: definition.steps.length,
    input: parsed,
  };
}

export function getCreateAutomationApprovalTitle(details: CreateAutomationApprovalDetails) {
  return `Create automation “${details.name}”?`;
}

export function getCreateAutomationApprovalDescription(details: CreateAutomationApprovalDetails) {
  const trigger = details.triggerType.replaceAll(".", " ");
  return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
}
