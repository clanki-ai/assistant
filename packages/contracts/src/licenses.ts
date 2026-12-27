import * as Schema from "effect/Schema";

const licenseSchema = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  /** As the package names it, such as "MIT". */
  license: Schema.NullOr(Schema.String),
  /** The text of its license and notice files. */
  notice: Schema.NullOr(Schema.String),
});
export type License = typeof licenseSchema.Type;

/** What the builds of the apps put in the module `virtual:licenses`. */
export const licensesSchema = Schema.Array(licenseSchema);
