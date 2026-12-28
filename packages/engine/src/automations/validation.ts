import * as Effect from "effect/Effect";

import type { StepTools } from "./connected-tools.ts";
import { InvalidAutomation } from "./errors.ts";
import { extractTemplatePaths } from "./templates.ts";
import { validateAutomationReferences } from "./reference-validation.ts";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";

export const validateAutomationDefinition = Effect.fnUntraced(function* (
  definition: AutomationDefinition,
  tools: StepTools,
) {
  const stepKeys = new Set<string>();

  for (const step of definition.steps) {
    if (stepKeys.has(step.key)) {
      return yield* Effect.fail(new InvalidAutomation(`Duplicate step key "${step.key}"`));
    }
    stepKeys.add(step.key);

    // The contract keeps `tools`: one saved automation that does not parse would stop them all.
    if (step.type === "run_agent" && (step.tools ?? []).length > 0) {
      return yield* Effect.fail(
        new InvalidAutomation(
          `Step "${step.key}" cannot use tools yet. Give it an outputSchema instead`,
        ),
      );
    }

    if (step.type === "start_task") {
      if (definition.trigger.type !== "schedule") {
        return yield* Effect.fail(
          new InvalidAutomation(
            `Step "${step.key}" can only start a task on a schedule, not when a row changes`,
          ),
        );
      }
      // Text from elsewhere, such as the answer of a server, would become an instruction to the task.
      if (extractTemplatePaths(step.brief).some((path) => !path.startsWith("trigger."))) {
        return yield* Effect.fail(
          new InvalidAutomation(
            `The brief of step "${step.key}" can only use {{trigger.scheduledAt}} and {{trigger.previousAt}}, not the results of other steps`,
          ),
        );
      }
    }
  }

  yield* validateAutomationReferences(definition, tools);
});
