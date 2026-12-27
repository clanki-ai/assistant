import * as Schema from "effect/Schema";

import { trimmed } from "../schema.ts";

/** The name of the folder of an app, so it must not be able to lead to another one. */
export const appSlugSchema = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  Schema.isMaxLength(64),
);

/** What `app.json` can hold. */
export const appManifestSchema = Schema.Struct({
  name: trimmed({ minLength: 1, maxLength: 100 }),
});

export const appSummarySchema = Schema.Struct({ slug: Schema.String, name: Schema.String });
export const appSchema = Schema.Struct({ ...appSummarySchema.fields, source: Schema.String });

export type AppSummary = typeof appSummarySchema.Type;
export type App = typeof appSchema.Type;
