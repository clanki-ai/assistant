import { isCoreTypeName } from "@clanki/contracts/ontology/types";

import { AppError } from "@clanki/contracts/errors";
import { validateAutomationReferences } from "./reference-validation.ts";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";

export function validateAutomationDefinition(definition: AutomationDefinition): void {
  const stepKeys = new Set<string>();

  for (const step of definition.steps) {
    if (stepKeys.has(step.key)) {
      throw new AppError(`Duplicate step key "${step.key}"`, "validation_error", 400);
    }
    stepKeys.add(step.key);
  }

  for (const step of definition.steps) {
    if ("entity" in step && isCoreTypeName(step.entity)) {
      throw new AppError(
        `Entity "${step.entity}" is reserved for integrations and cannot be targeted by automation actions`,
        "validation_error",
        400,
      );
    }
  }

  validateAutomationReferences(definition);
}
