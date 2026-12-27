import * as Effect from "effect/Effect";
import { isObject } from "effect/Predicate";
import * as Schema from "effect/Schema";

import { strictStruct } from "@clanki/contracts/schema";

import { StepFailed } from "./errors.ts";

function propertySchemaFromJsonSchema(property: unknown): Schema.Codec<unknown> {
  if (!isObject(property)) {
    return Schema.Unknown;
  }

  switch (property.type) {
    case "string":
      return Schema.String;
    case "number":
      return Schema.Finite;
    case "integer":
      return Schema.Int;
    case "boolean":
      return Schema.Boolean;
    case "null":
      return Schema.Null;
    case "array":
      return Schema.Array(propertySchemaFromJsonSchema(property.items));
    case "object":
      return toAnswerSchema(property);
    default:
      return Schema.Unknown;
  }
}

export function resolvePropertyEntries(schema: Record<string, unknown>): {
  properties: Record<string, unknown>;
  required: string[];
} {
  const reservedKeys = new Set(["type", "required", "properties", "additionalProperties"]);
  const properties = isObject(schema.properties)
    ? schema.properties
    : Object.fromEntries(
        // With the schema of a value, it is a field that happens to have that name.
        Object.entries(schema).filter(([key, value]) => !reservedKeys.has(key) || isObject(value)),
      );
  const required = Array.isArray(schema.required)
    ? schema.required.filter((field): field is string => typeof field === "string")
    : Object.keys(properties);

  return { properties, required };
}

function toAnswerSchema(schema: Record<string, unknown>) {
  const { properties, required } = resolvePropertyEntries(schema);
  const fields: Record<string, Schema.Codec<unknown> | Schema.optionalKey<Schema.Codec<unknown>>> =
    {};

  for (const [key, property] of Object.entries(properties)) {
    const fieldSchema = propertySchemaFromJsonSchema(property);
    fields[key] = required.includes(key) ? fieldSchema : Schema.optionalKey(fieldSchema);
  }

  return strictStruct(fields);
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

export const parseAgentOutput = (output: unknown, schema: Record<string, unknown>) =>
  Schema.decodeUnknownEffect(toAnswerSchema(schema))(output).pipe(
    Effect.mapError(({ message }) => new StepFailed(message)),
  );
