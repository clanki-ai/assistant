import type { RunContext, StepCondition } from "@clanki/contracts/automations/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
  const isTruthy = Boolean(value);

  switch (condition.op) {
    case "eq":
      return value === condition.value;
    case "neq":
      return value !== condition.value;
    case "truthy":
      return isTruthy;
    case "falsy":
      return !isTruthy;
    default:
      return true;
  }
}
