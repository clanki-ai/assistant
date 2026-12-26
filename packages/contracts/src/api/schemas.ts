import { z } from "zod";

import { providerStatusSchema } from "../providers/status.ts";
import { noContent } from "./contract.ts";

export const apiFailureSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export function apiSuccessSchema<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    data: dataSchema,
  });
}

export const sessionInfoSchema = z.object({
  kind: z.enum(["desktop", "browser", "app"]),
  createdAt: z.coerce.date(),
});

export type SessionInfo = z.infer<typeof sessionInfoSchema>;

/** A one-time link, or the secret in the data folder of the server. */
export const credentialSchema = z.union([
  z.strictObject({
    link: z.string(),
    /** Only the phone app says this. A fixed list, because the devices list shows it. */
    app: z.enum(["iPhone", "iPad"]).optional(),
  }),
  z.strictObject({ secret: z.string() }),
]);

/** The phone app gets a token to keep. Others get a cookie and an empty answer. */
export const sessionOpenedSchema = z.union([z.object({ token: z.string() }), noContent]);

export type SessionOpened = z.infer<typeof sessionOpenedSchema>;

export type Credential = z.infer<typeof credentialSchema>;

export const signInStepSchema = z.object({ url: z.string(), needsCode: z.boolean() });

export const providerInfoSchema = z.object({
  name: z.string(),
  displayName: z.string(),
  isChosen: z.boolean(),
  /** Null for the provider's own default. */
  models: z.object({ chat: z.string().nullable(), automation: z.string().nullable() }),
  status: providerStatusSchema,
  /** Whether signing out also signs out the vendor's own program. */
  sharesSignIn: z.boolean(),
  /** A sign-in that waits for the user. */
  signIn: signInStepSchema.nullable(),
});

export const modelsSchema = z.array(
  z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() }),
);

export const chooseProviderSchema = z.object({ provider: z.string() });
export const chooseModelSchema = z.object({
  purpose: z.enum(["chat", "automation"]),
  model: z.string().min(1).nullable(),
});
export const signInCodeSchema = z.object({ code: z.string().trim().regex(/^\S+$/).max(2_000) });

export type ProviderInfo = z.infer<typeof providerInfoSchema>;
export type SignInStepInfo = z.infer<typeof signInStepSchema>;
