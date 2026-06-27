import { z } from "zod";

import { apiFailureSchema, apiSuccessSchema } from "#/lib/api/schemas.ts";

import {
  automationRecordSchema,
  updateAutomationSchema,
  type UpdateAutomationInput,
} from "./types.ts";

async function readApiResponse<T>(response: Response, dataSchema: z.ZodType<T>): Promise<T> {
  const body: unknown = await response.json();
  const failure = apiFailureSchema.safeParse(body);
  if (failure.success) {
    throw new Error(failure.data.error.message);
  }

  const success = apiSuccessSchema(dataSchema).safeParse(body);
  if (!response.ok || !success.success) {
    throw new Error("Request failed");
  }

  return success.data.data;
}

async function apiRequest<T>(
  path: string,
  dataSchema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  return readApiResponse(response, dataSchema);
}

export function updateAutomation(id: number, input: UpdateAutomationInput) {
  const parsed = updateAutomationSchema.parse(input);
  return apiRequest(`/api/automations/${id}`, automationRecordSchema, {
    method: "PATCH",
    body: JSON.stringify(parsed),
  });
}

export function deleteAutomation(id: number) {
  return apiRequest(`/api/automations/${id}`, z.object({ deleted: z.literal(true) }), {
    method: "DELETE",
  });
}
