import type { z } from "zod";

import { createAutomationSchema } from "@clanki/contracts/automations/types";

import type { CreateAutomationApprovalDetails } from "./types.ts";

function createAutomationApprovalDetailsFromInput(
  input: z.output<typeof createAutomationSchema>,
): CreateAutomationApprovalDetails {
  return {
    kind: "create_automation",
    name: input.name,
    enabled: input.enabled,
    triggerType: input.definition.trigger.type,
    triggerEntity: input.definition.trigger.entity,
    stepCount: input.definition.steps.length,
    input,
  };
}

export function parseCreateAutomationApprovalDetails(
  input: unknown,
): CreateAutomationApprovalDetails | null {
  const parsed = createAutomationSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return createAutomationApprovalDetailsFromInput(parsed.data);
}

export function getCreateAutomationApprovalTitle(details: CreateAutomationApprovalDetails) {
  return `Create automation “${details.name}”?`;
}

export function getCreateAutomationApprovalDescription(details: CreateAutomationApprovalDetails) {
  const trigger = details.triggerType.replaceAll(".", " ");
  return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
}
