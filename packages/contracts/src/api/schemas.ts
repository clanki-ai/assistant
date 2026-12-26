import * as Schema from "effect/Schema";

import { providerStatusSchema } from "../providers/status.ts";
import { nonEmptyStringSchema, strictStruct, trimmed } from "../schema.ts";
import { noContent } from "./contract.ts";

export const apiFailureSchema = Schema.Struct({
  error: Schema.Struct({ code: Schema.String, message: Schema.String }),
});

export function apiSuccessSchema<Data>(dataSchema: Schema.Codec<Data, unknown>) {
  return Schema.Struct({ data: dataSchema });
}

export const sessionInfoSchema = Schema.Struct({
  kind: Schema.Literals(["desktop", "browser", "app"]),
  createdAt: Schema.DateFromString,
});

export type SessionInfo = typeof sessionInfoSchema.Type;

/** A one-time link, or the secret in the data folder of the server. */
export const credentialSchema = Schema.Union([
  strictStruct({
    link: Schema.String,
    /** Only the phone app says this. A fixed list, because the devices list shows it. */
    app: Schema.optionalKey(Schema.Literals(["iPhone", "iPad"])),
  }),
  strictStruct({ secret: Schema.String }),
]);

/** The phone app gets a token to keep. Others get a cookie and an empty answer. */
export const sessionOpenedSchema = Schema.Union([
  Schema.Struct({ token: Schema.String }),
  noContent,
]);

export type SessionOpened = typeof sessionOpenedSchema.Type;

export type Credential = typeof credentialSchema.Type;

export const signInStepSchema = Schema.Struct({ url: Schema.String, needsCode: Schema.Boolean });

export const providerInfoSchema = Schema.Struct({
  name: Schema.String,
  displayName: Schema.String,
  isChosen: Schema.Boolean,
  /** Null for the provider's own default. */
  models: Schema.Struct({
    chat: Schema.NullOr(Schema.String),
    automation: Schema.NullOr(Schema.String),
  }),
  status: providerStatusSchema,
  /** Whether signing out also signs out the vendor's own program. */
  sharesSignIn: Schema.Boolean,
  /** A sign-in that waits for the user. */
  signIn: Schema.NullOr(signInStepSchema),
});

export const modelsSchema = Schema.Array(
  Schema.Struct({ id: Schema.String, name: Schema.String, isDefault: Schema.Boolean }),
);

export const chooseProviderSchema = Schema.Struct({ provider: Schema.String });
export const chooseModelSchema = Schema.Struct({
  purpose: Schema.Literals(["chat", "automation"]),
  model: Schema.NullOr(nonEmptyStringSchema),
});
export const signInCodeSchema = Schema.Struct({
  code: trimmed({ maxLength: 2_000 }).check(Schema.isPattern(/^\S+$/)),
});

export type ModelChoice = typeof chooseModelSchema.Type;
export type ProviderInfo = typeof providerInfoSchema.Type;
export type SignInStepInfo = typeof signInStepSchema.Type;
