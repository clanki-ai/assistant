import type { IntegrationRecord, IntegrationSyncRunRecord, IntegrationTypeInfo } from "./types.ts";

type ApiSuccess<T> = { data: T };
type ApiFailure = { error: { code: string; message: string } };

async function readApiResponse<T>(response: Response): Promise<T> {
  const body = (await response.json()) as ApiSuccess<T> | ApiFailure;

  if ("error" in body && body.error) {
    throw new Error(body.error.message);
  }

  if (!response.ok || !("data" in body)) {
    throw new Error("Request failed");
  }

  return body.data;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  return readApiResponse<T>(response);
}

export function createIntegration(input: {
  type: "gmail";
  displayName: string;
  config?: Record<string, unknown>;
}) {
  return apiRequest<IntegrationRecord>("/api/integrations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function refreshIntegration(id: number) {
  return apiRequest<IntegrationRecord>(`/api/integrations/${id}/refresh`, {
    method: "POST",
  });
}

export function syncIntegration(id: number) {
  return apiRequest<IntegrationSyncRunRecord>(`/api/integrations/${id}/sync`, {
    method: "POST",
  });
}

export function listIntegrationRuns(id: number) {
  return apiRequest<IntegrationSyncRunRecord[]>(`/api/integrations/${id}/runs`);
}

export function deleteIntegration(id: number) {
  return apiRequest<IntegrationRecord>(`/api/integrations/${id}`, {
    method: "DELETE",
  });
}

export function listIntegrationTypes() {
  return apiRequest<IntegrationTypeInfo[]>("/api/integrations/types");
}
