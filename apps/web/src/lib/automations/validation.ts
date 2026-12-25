import { isIntegrationReservedEntityName } from "#/lib/integrations/reserved-names.ts";

import { AutomationError } from "./errors.ts";
import { validateAutomationReferences } from "./reference-validation.ts";
import type { AutomationDefinition, AutomationStep } from "./types.ts";

function collectActionEntities(steps: AutomationStep[]): string[] {
  const entities: string[] = [];

  for (const step of steps) {
    if (step.type === "insert_row" || step.type === "update_row" || step.type === "upsert_row") {
      entities.push(step.entity);
    }
  }

  return entities;
}

export function validateAutomationDefinition(definition: AutomationDefinition): void {
  const stepKeys = new Set<string>();

  for (const step of definition.steps) {
    if (stepKeys.has(step.key)) {
      throw new AutomationError(`Duplicate step key "${step.key}"`, "validation_error", 400);
    }
    stepKeys.add(step.key);
  }

  for (const entity of collectActionEntities(definition.steps)) {
    if (isIntegrationReservedEntityName(entity)) {
      throw new AutomationError(
        `Entity "${entity}" is reserved for integrations and cannot be targeted by automation actions`,
        "validation_error",
        400,
      );
    }
  }

  validateAutomationReferences(definition);
}
