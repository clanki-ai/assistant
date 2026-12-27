import { isObject } from "effect/Predicate";

import type { RowValues } from "../ontology/types.ts";

type InputValue = { name: string; value: RowValues[string] };

function listValues(name: string, value: unknown): InputValue[] {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return [{ name, value }];
  }
  const inside = isObject(value) || Array.isArray(value) ? Object.entries(value) : [];
  return inside.length === 0
    ? [{ name, value: null }]
    : inside.flatMap(([key, item]) => listValues(`${name}.${key}`, item));
}

/** Every value in the input of a tool, also inside others, with a name such as `labels.0`. */
export const listInputValues = (input: Record<string, unknown>): InputValue[] =>
  Object.entries(input).flatMap(([name, value]) => listValues(name, value));
