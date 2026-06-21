import type { z } from "zod";

import { apiFailureSchema, apiSuccessSchema } from "#/lib/api/schemas.ts";
import { integrationRecordSchema, integrationSyncRunRecordSchema } from "./types.ts";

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

export function createIntegration(input: {
  type: "gmail";
  displayName: string;
  config?: Record<string, unknown>;
}) {
  return apiRequest("/api/integrations", integrationRecordSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function refreshIntegration(id: number) {
  return apiRequest(`/api/integrations/${id}/refresh`, integrationRecordSchema, {
    method: "POST",
  });
}

export function syncIntegrationNow(id: number) {
  return apiRequest(`/api/integrations/${id}/sync`, integrationSyncRunRecordSchema, {
    method: "POST",
  });
}

export function deleteIntegration(id: number) {
  return apiRequest(`/api/integrations/${id}`, integrationRecordSchema, {
    method: "DELETE",
  });
}
