import { providerStatusSchema } from "@clanki/providers/status";
import { z } from "zod";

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

/** What the login page may offer. */
export const signInOptionsSchema = z.object({
  canCreateAccount: z.boolean(),
  google: z.boolean(),
});

export type SignInOptions = z.infer<typeof signInOptionsSchema>;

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

export const modelsSchema = z.array(z.object({ id: z.string(), name: z.string() }));

export const chooseProviderSchema = z.object({ provider: z.string() });
export const chooseModelSchema = z.object({
  purpose: z.enum(["chat", "automation"]),
  model: z.string().min(1).nullable(),
});
export const signInCodeSchema = z.object({ code: z.string().trim().regex(/^\S+$/).max(2_000) });

export type ProviderInfo = z.infer<typeof providerInfoSchema>;
export type SignInStepInfo = z.infer<typeof signInStepSchema>;
