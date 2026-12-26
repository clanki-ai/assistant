import { z } from "zod";

export const jsonRecordSchema = z.record(z.string(), z.unknown());

export function parseJsonRecord(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }

  const result = jsonRecordSchema.safeParse(parsed);
  return result.success ? result.data : {};
}

export function parseUnknown<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(message);
  }
  return result.data;
}
