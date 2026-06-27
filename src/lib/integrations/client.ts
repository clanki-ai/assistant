import { apiRequest } from "#/lib/api/client.ts";

import { integrationRecordSchema, integrationSyncRunRecordSchema } from "./types.ts";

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
