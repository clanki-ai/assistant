import { apiRequest } from "#/lib/api/client.ts";

import {
  integrationApi,
  integrationsApi,
  integrationSyncApi,
} from "@clanki/contracts/api/endpoints";

/** Tests the key first, and fails with an explanation for the user when Google refuses it. */
export function connectGmail({ address, key }: { address: string; key: string }) {
  return apiRequest(integrationsApi, "POST", { body: { type: "gmail", address, key } });
}

export function syncIntegrationNow(id: number) {
  return apiRequest(integrationSyncApi, "POST", { params: { id: String(id) } });
}

export function disconnectIntegration(id: number) {
  return apiRequest(integrationApi, "DELETE", { params: { id: String(id) } });
}
