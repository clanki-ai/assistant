import { createAutomationSchema } from "@clanki/contracts/automations/types";

import type { CreateAutomationApprovalDetails } from "./types.ts";

export function parseCreateAutomationApprovalDetails(
  input: unknown,
): CreateAutomationApprovalDetails | null {
  const parsed = createAutomationSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  const { name, enabled, definition } = parsed.data;
  return {
    kind: "create_automation",
    name,
    enabled,
    triggerType: definition.trigger.type,
    triggerEntity: definition.trigger.entity,
    stepCount: definition.steps.length,
    input: parsed.data,
  };
}

export function getCreateAutomationApprovalTitle(details: CreateAutomationApprovalDetails) {
  return `Create automation “${details.name}”?`;
}

export function getCreateAutomationApprovalDescription(details: CreateAutomationApprovalDetails) {
  const trigger = details.triggerType.replaceAll(".", " ");
  return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
}
