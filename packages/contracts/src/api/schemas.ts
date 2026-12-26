import { z } from "zod";

import { providerStatusSchema } from "../providers/status.ts";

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
  kind: z.enum(["desktop", "browser"]),
  createdAt: z.coerce.date(),
});

export type SessionInfo = z.infer<typeof sessionInfoSchema>;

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

/** The id in an address. Null when it is not a positive whole number. */
export function parsePositiveId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}
