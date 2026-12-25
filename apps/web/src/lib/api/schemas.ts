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

export const aiProviderInfoSchema = z.object({
  /** The value of `AI_PROVIDER`. */
  configured: z.string().nullable(),
  /** Null when no provider is configured, or one that this version does not support. */
  provider: z
    .object({
      displayName: z.string(),
      models: z.object({ chat: z.string(), automation: z.string() }),
      status: z.discriminatedUnion("state", [
        z.object({
          state: z.literal("signed-in"),
          account: z.string().optional(),
          expiresAt: z.coerce.date().optional(),
        }),
        z.object({ state: z.literal("signed-out"), message: z.string() }),
      ]),
    })
    .nullable(),
});

export type AiProviderInfo = z.infer<typeof aiProviderInfoSchema>;
