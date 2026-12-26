import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";

import type { ConnectMailboxInput } from "./mail/types.ts";
import { integrationRecordSchema, integrationSyncRunRecordSchema } from "./types.ts";

/** Tests the key first, and fails with an explanation for the user when Google refuses it. */
export function connectGmail({ address, key }: { address: string; key: string }) {
  const input: ConnectMailboxInput = { type: "gmail", address, key };
  return apiRequest("/api/integrations", integrationRecordSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function syncIntegrationNow(id: number) {
  return apiRequest(`/api/integrations/${id}/sync`, integrationSyncRunRecordSchema, {
    method: "POST",
  });
}

export function disconnectIntegration(id: number) {
  return apiRequest(`/api/integrations/${id}`, integrationRecordSchema, { method: "DELETE" });
}

export function dismissGmailNotice() {
  return apiRequest("/api/integrations/gmail-notice", z.boolean(), { method: "DELETE" });
}
