import type { z } from "zod";

import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";

/** An error that the server answered with. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function readApiResponse<T>(response: Response, dataSchema: z.ZodType<T>): Promise<T> {
  const body: unknown = await response.json();
  const failure = apiFailureSchema.safeParse(body);
  if (failure.success) {
    throw new ApiError(failure.data.error.code, failure.data.error.message);
  }

  const success = apiSuccessSchema(dataSchema).safeParse(body);
  if (!response.ok || !success.success) {
    throw new Error("Request failed");
  }

  return success.data.data;
}

export async function apiRequest<T>(
  path: string,
  dataSchema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (Boolean(init?.body) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  return readApiResponse(response, dataSchema);
}
