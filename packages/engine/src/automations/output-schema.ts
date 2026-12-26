import * as Effect from "effect/Effect";
import { z } from "zod";

import { StepFailed } from "./errors.ts";
import { isRecord } from "./is-record.ts";

function propertySchemaFromJsonSchema(property: unknown): z.ZodType {
  if (!isRecord(property)) {
    return z.unknown();
  }

  switch (property.type) {
    case "string":
      return z.string();
    case "number":
      return z.number();
    case "integer":
      return z.number().int();
    case "boolean":
      return z.boolean();
    case "null":
      return z.null();
    case "array":
      return z.array(propertySchemaFromJsonSchema(property.items));
    case "object":
      return buildZodSchemaFromOutputSchema(property);
    default:
      return z.unknown();
  }
}

function resolvePropertyEntries(schema: Record<string, unknown>): {
  properties: Record<string, unknown>;
  required: string[];
} {
  const reservedKeys = new Set(["type", "required", "properties", "additionalProperties"]);
  const properties = isRecord(schema.properties)
    ? schema.properties
    : Object.fromEntries(Object.entries(schema).filter(([key]) => !reservedKeys.has(key)));
  const required = Array.isArray(schema.required)
    ? schema.required.filter((field): field is string => typeof field === "string")
    : Object.keys(properties);

  return { properties, required };
}

function buildZodSchemaFromOutputSchema(schema: Record<string, unknown>) {
  const { properties, required } = resolvePropertyEntries(schema);
  const shape: Record<string, z.ZodType> = {};

  for (const [key, property] of Object.entries(properties)) {
    const fieldSchema = propertySchemaFromJsonSchema(property);
    shape[key] = required.includes(key) ? fieldSchema : fieldSchema.optional();
  }

  return z.object(shape).strict();
}

export function toStructuredOutputJsonSchema(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const { properties, required } = resolvePropertyEntries(schema);

  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

export const parseAgentOutput = Effect.fnUntraced(function* (
  output: unknown,
  schema: Record<string, unknown>,
) {
  const zodSchema = buildZodSchemaFromOutputSchema(schema);
  const parsed = zodSchema.safeParse(output);

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Agent output did not match outputSchema";
    return yield* Effect.fail(new StepFailed(message));
  }

  return parsed.data;
});
