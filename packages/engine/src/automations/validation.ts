import * as Effect from "effect/Effect";

import type { StepTools } from "./connected-tools.ts";
import { InvalidAutomation } from "./errors.ts";
import { findTemplateProblem } from "./filters.ts";
import { extractTemplatePaths } from "./templates.ts";
import { validateAutomationReferences } from "./reference-validation.ts";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";

export const validateAutomationDefinition = Effect.fnUntraced(function* (
  definition: AutomationDefinition,
  tools: StepTools,
  /** Empty while the entity of `forEach` does not exist. */
  eachColumns: readonly string[],
) {
  const { trigger, forEach } = definition;
  if (forEach && trigger.type !== "schedule") {
    return yield* Effect.fail(
      new InvalidAutomation(
        "forEach only works with a schedule. When a row starts the automation, use that row as trigger.row",
      ),
    );
  }

  const stepKeys = new Set<string>();

  for (const step of definition.steps) {
    if (stepKeys.has(step.key)) {
      return yield* Effect.fail(new InvalidAutomation(`Duplicate step key "${step.key}"`));
    }
    stepKeys.add(step.key);

    const { when } = step;
    const problem =
      when?.op === "eq" || when?.op === "neq" ? findTemplateProblem(when.value) : null;
    if (when && problem !== null) {
      return yield* Effect.fail(
        new InvalidAutomation(`"${when.path}" ${problem}, in the condition on step "${step.key}"`),
      );
    }

    if (step.type === "start_task") {
      // A task looks up rows itself, and the text of a row would become an instruction to it.
      if (trigger.type !== "schedule" || forEach) {
        return yield* Effect.fail(
          new InvalidAutomation(
            `Step "${step.key}" can only start a task on a schedule without forEach, not for a row`,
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

  yield* validateAutomationReferences(definition, tools, eachColumns);
});
