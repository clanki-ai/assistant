import type { SymbolViewProps } from "expo-symbols";

import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";

export const SYNCED_ICONS: Record<IntegrationType, SymbolViewProps["name"]> = {
  gmail: "envelope",
  icloud: "calendar",
};

type Status = { value: string; isAlert?: boolean };

export const isConnected = (integration: IntegrationRecord | undefined) =>
  integration !== undefined && integration.status !== "disconnected";

const SYNCED_STATUS: Record<IntegrationRecord["status"], Status | null> = {
  connected: null,
  disconnected: null,
  syncing: { value: "Importing" },
  error: { value: "Needs attention", isAlert: true },
};

/** Null when there is nothing to say about it. */
export const describeSynced = (integration: IntegrationRecord | undefined) =>
  integration ? SYNCED_STATUS[integration.status] : null;

export function describeServer({ status, tools }: McpServerRecord): Status | null {
  if (status !== "connected") {
    return { value: status === "expired" ? "Sign in again" : "Needs attention", isAlert: true };
  }
  return tools.some(({ changedSinceAllowed }) => changedSinceAllowed)
    ? { value: "Review changes", isAlert: true }
    : null;
}
