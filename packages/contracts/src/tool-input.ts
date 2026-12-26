import * as JsonSchema from "effect/JsonSchema";
import * as Schema from "effect/Schema";

/** What Effect does not tell by itself. `strictStruct` sets it. */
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

/**
 * A schema in the form that a tool of the AI takes: what checks the input, and what describes it to
 * the model.
 */
export function toToolInput<Input>(schema: Schema.Codec<Input, unknown>) {
  const { validate, vendor, version } = Schema.toStandardSchemaV1(schema)["~standard"];
  const jsonSchema = {
    input: () => describe(schema),
    output: () => describe(Schema.toType(schema)),
  };
  return { "~standard": { validate, vendor, version, jsonSchema } };
}
