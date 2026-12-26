import * as Schema from "effect/Schema";

/** For a collection, whose rows are parsed already: they hold a `Date`, not its text. */
export const toRowSchema = <Row>(schema: Schema.Codec<Row, unknown>) =>
  Schema.toStandardSchemaV1(Schema.toType(schema));
