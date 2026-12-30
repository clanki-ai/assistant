import type { RunContext, StepCondition } from "@clanki/contracts/automations/types";

import { isSameValue } from "./filters.ts";
import { getRunContextValue } from "./templates.ts";

export function evaluateStepCondition(
  condition: StepCondition | undefined,
  context: RunContext,
): boolean {
  if (!condition) {
    return true;
  }

  const value = getRunContextValue(context, condition.path);
  const isTruthy = Boolean(value);

  switch (condition.op) {
    case "eq":
      return isSameValue(value, condition.value);
    case "neq":
      return !isSameValue(value, condition.value);
    case "truthy":
      return isTruthy;
    case "falsy":
      return !isTruthy;
  }
}
