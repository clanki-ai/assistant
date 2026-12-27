import { isObject } from "effect/Predicate";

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

/** Objects inside get the same strict form, so that an answer cannot bring fields nobody asked for. */
function closeObjects(property: unknown): unknown {
  if (!isObject(property)) {
    return property;
  }
  switch (property.type) {
    case "array":
      return property.items === undefined
        ? property
        : { ...property, items: closeObjects(property.items) };
    case "object":
      return { ...property, ...toStructuredOutputJsonSchema(property) };
    default:
      return property;
  }
}

export function toStructuredOutputJsonSchema(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const { properties, required } = resolvePropertyEntries(schema);

  return {
    type: "object",
    properties: Object.fromEntries(
      Object.entries(properties).map(([key, property]) => [key, closeObjects(property)]),
    ),
    required,
    additionalProperties: false,
  };
}
