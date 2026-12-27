import * as JsonSchema from "effect/JsonSchema";
import * as Schema from "effect/Schema";

/** Effect does not tell these by itself. */
const TOLD_ANNOTATIONS = new Set(["additionalProperties"]);

function describe(schema: Schema.Constraint) {
  const { schema: described, definitions } = Schema.toJsonSchemaDocument(schema, {
    includeAnnotationKey: (key) => TOLD_ANNOTATIONS.has(key),
  });
  return {
    $schema: JsonSchema.META_SCHEMA_URI_DRAFT_2020_12,
    ...described,
    ...(Object.keys(definitions).length > 0 && { $defs: definitions }),
  };
}

export function toToolInput<Input>(schema: Schema.Codec<Input, unknown>) {
  const { validate, vendor, version } = Schema.toStandardSchemaV1(schema)["~standard"];
  const jsonSchema = {
    input: () => describe(schema),
    output: () => describe(Schema.toType(schema)),
  };
  return { "~standard": { validate, vendor, version, jsonSchema } };
}
