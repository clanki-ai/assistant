import { z } from "zod";

import { parseUnknown, jsonRecordSchema } from "#/lib/zod/json.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function propertySchemaFromJsonSchema(property: unknown): z.ZodTypeAny {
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
    case "array": {
      const hasItems = Boolean(property.items);
      const itemSchema = hasItems ? propertySchemaFromJsonSchema(property.items) : z.unknown();
      return z.array(itemSchema);
    }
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
  if (isRecord(schema.properties)) {
    const required = Array.isArray(schema.required)
      ? schema.required.filter((field): field is string => typeof field === "string")
      : Object.keys(schema.properties);

    return { properties: schema.properties, required };
  }

  const reservedKeys = new Set(["type", "required", "properties", "additionalProperties"]);
  const properties = Object.fromEntries(
    Object.entries(schema).filter(([key]) => !reservedKeys.has(key)),
  );
  const required = Array.isArray(schema.required)
    ? schema.required.filter((field): field is string => typeof field === "string")
    : Object.keys(properties);

  return { properties, required };
}

export function buildZodSchemaFromOutputSchema(schema: Record<string, unknown>): z.ZodTypeAny {
  const { properties, required } = resolvePropertyEntries(schema);
  const shape: Record<string, z.ZodTypeAny> = {};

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

export function parseAgentOutput(
  output: unknown,
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const zodSchema = buildZodSchemaFromOutputSchema(schema);
  const parsed = zodSchema.safeParse(output);

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Agent output did not match outputSchema";
    throw new Error(message);
  }

  return parseUnknown(jsonRecordSchema, parsed.data, "Agent output was not a JSON object");
}
