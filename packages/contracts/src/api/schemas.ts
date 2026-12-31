import * as Schema from "effect/Schema";

import { chatFileMimeTypeSchema } from "../chats/files.ts";
import { modelChoiceSchema } from "../providers/model.ts";
import { usageLimitSchema } from "../providers/limits.ts";
import { providerStatusSchema } from "../providers/status.ts";
import { strictStruct, trimmed, withDefault } from "../schema.ts";
import { noContent } from "./contract.ts";

export const apiFailureSchema = Schema.Struct({
  error: Schema.Struct({ code: Schema.String, message: Schema.String }),
});

export function apiSuccessSchema<Data>(dataSchema: Schema.Codec<Data, unknown>) {
  return Schema.Struct({
    data: dataSchema,
    /** The last change that the data surely has. Only of a `GET` with topics. */
    change: Schema.optionalKey(Schema.Int),
  });
}

/**
 * Raise it with a change of the API that the desktop app, or the server on another computer that it
 * uses, does not understand when only one of the two is updated.
 */
export const API_VERSION = 2;

export const sessionInfoSchema = Schema.Struct({
  kind: Schema.Literals(["desktop", "browser", "app"]),
  /** Servers from before there was a version do not send it. */
  apiVersion: Schema.optionalKey(Schema.Int),
  /** Only for a guest: what the owner called them, and the name of the space. */
  guest: Schema.optionalKey(Schema.Struct({ name: Schema.String, space: Schema.String })),
});

export const credentialSchema = Schema.Union([
  strictStruct({
    link: Schema.String,
    /** Fixed values, because the devices list shows them. The desktop app is "a computer". */
    app: Schema.optionalKey(Schema.Literals(["iPhone", "a computer"])),
  }),
  strictStruct({ secret: Schema.String }),
]);

export const sessionOpenedSchema = Schema.Union([
  Schema.Struct({ token: Schema.String }),
  noContent,
]);

export type Credential = typeof credentialSchema.Type;

export const signInStepSchema = Schema.Struct({
  url: Schema.String,
  /** Whether the page at `url` ends with a code that the user has to paste. */
  needsCode: Schema.Boolean,
  /** Needs no code, but works only in a browser on the computer that runs Clanki. */
  localUrl: Schema.NullOr(Schema.String),
});

const signInMethodSchema = Schema.Struct({ id: Schema.String, name: Schema.String });
export const startSignInSchema = Schema.Struct({
  /** Null for the first one, and for a provider without a choice. */
  method: Schema.NullOr(Schema.String),
});

const installInfoSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("running") }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);

export const providerInfoSchema = Schema.Struct({
  name: Schema.String,
  displayName: Schema.String,
  status: providerStatusSchema,
  sharesSignIn: Schema.Boolean,
  /** What it can read, besides images. A server up to 0.1.18 does not say it, and takes no files. */
  fileTypes: withDefault(Schema.Array(chatFileMimeTypeSchema), []),
  /** The first is the usual one. Empty when there is nothing to choose. */
  signInMethods: Schema.Array(signInMethodSchema),
  signIn: Schema.NullOr(signInStepSchema),
  /** Of the program that it needs. A server up to 0.1.18 does not say it, and installs nothing. */
  install: withDefault(Schema.NullOr(installInfoSchema), null),
});

export const modelsSchema = Schema.Array(
  Schema.Struct({ id: Schema.String, name: Schema.String, isDefault: Schema.Boolean }),
);

export const usageLimitsSchema = Schema.Array(usageLimitSchema);

export const aiProblemSchema = Schema.Struct({ code: Schema.String, message: Schema.String });

export const aiSettingsSchema = Schema.Struct({
  /**
   * For a new thread. It keeps the model that it started with, until the user picks another.
   * Before the owner chose one, this is the default. Null when no AI is signed in.
   */
  chat: Schema.NullOr(modelChoiceSchema),
});
export const chooseModelSchema = Schema.Struct({
  chat: modelChoiceSchema,
});
export const signInCodeSchema = Schema.Struct({
  code: trimmed({ maxLength: 2_000 }).check(Schema.isPattern(/^\S+$/)),
});

export type AiProblem = typeof aiProblemSchema.Type;
export type ProviderInfo = typeof providerInfoSchema.Type;
export type InstallInfo = typeof installInfoSchema.Type;
export type SignInStepInfo = typeof signInStepSchema.Type;
