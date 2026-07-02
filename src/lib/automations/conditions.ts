import { isRecord } from "#/lib/zod/records.ts";

import type { RunContext, StepCondition } from "./types.ts";

function getPathValue(context: RunContext, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let current: unknown = context;

  for (const segment of segments) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[segment];
  }

  return current;
}

export function evaluateStepCondition(
  condition: StepCondition | undefined,
  context: RunContext,
): boolean {
  if (!condition) {
    return true;
  }

  const value = getPathValue(context, condition.path);

  switch (condition.op) {
    case "eq":
      return value === condition.value;
    case "neq":
      return value !== condition.value;
    case "truthy":
      return Boolean(value);
    case "falsy":
      return !value;
    default:
      return true;
  }
}
