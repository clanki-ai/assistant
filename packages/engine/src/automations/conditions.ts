import type { RunContext, StepCondition } from "@clanki/contracts/automations/types";
import { getDay, isDay, parseMoment } from "@clanki/contracts/dates";

import { isSameValue } from "./filters.ts";
import { getRunContextValue } from "./templates.ts";
import { resolveRelativeDay, type Today } from "./today.ts";

/** Null when it is neither a day nor a moment. */
function readDay(value: unknown, timeZone: string): string | null {
  if (typeof value !== "string" || isDay(value)) {
    return typeof value === "string" ? value : null;
  }
  const time = parseMoment(value, timeZone);
  return time === null ? null : getDay(time, timeZone);
}

export function evaluateStepCondition(
  condition: StepCondition | undefined,
  context: RunContext,
  today: Today,
): boolean {
  if (!condition) {
    return true;
  }

  const value = getRunContextValue(context, condition.path);
  const isTruthy = Boolean(value);
  const day = resolveRelativeDay(condition.value, today);
  const isSame =
    day === null ? isSameValue(value, condition.value) : readDay(value, today.timeZone) === day;

  switch (condition.op) {
    case "eq":
      return isSame;
    case "neq":
      return !isSame;
    case "truthy":
      return isTruthy;
    case "falsy":
      return !isTruthy;
  }
}
