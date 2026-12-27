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
  /** What the assistant was asked to make. */
  description: Schema.optionalKey(Schema.String),
});

/** Says whether the app exists, so that the card can tell that a page is replaced. */
export const saveAppSchema = Schema.Struct({
  action: Schema.Literals(["create", "change"]),
  name: appSlugSchema,
  /** Short enough to show all of it on the card. */
  brief: trimmed({ minLength: 1, maxLength: 2000 }),
});

export const deleteAppSchema = Schema.Struct({ name: appSlugSchema });

export const appSummarySchema = Schema.Struct({ slug: Schema.String, name: Schema.String });
export const appSchema = Schema.Struct({ ...appSummarySchema.fields, source: Schema.String });

export type SaveAppInput = typeof saveAppSchema.Type;
export type AppManifest = typeof appManifestSchema.Type;
export type AppSummary = typeof appSummarySchema.Type;
export type App = typeof appSchema.Type;
