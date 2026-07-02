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

export function apiDataResponseSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([apiSuccessSchema(dataSchema), apiFailureSchema]);
}
