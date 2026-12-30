import type { Device } from "@clanki/contracts/api/devices";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { mcpCatalog, type McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";

import { syncedServices, type SyncedServiceInfo } from "./synced-services.ts";

/** The sign-in of an MCP server cannot return to a web browser. */
export const canConnectServers = (kind: Device["kind"]) => kind !== "browser";

export type ServiceStatus = { type: "connected" | "busy" | "needs-attention"; label: string };

const SYNCED_STATUS: Record<IntegrationRecord["status"], ServiceStatus | null> = {
  connected: { type: "connected", label: "Connected" },
  syncing: { type: "busy", label: "Importing" },
  error: { type: "needs-attention", label: "Needs attention" },
  disconnected: null,
};

/** Null when it is not connected. */
export const getSyncedStatus = (integration: IntegrationRecord | undefined) =>
  integration ? SYNCED_STATUS[integration.status] : null;

const SERVER_STATUS: Record<McpServerRecord["status"], ServiceStatus> = {
  connected: { type: "connected", label: "Connected" },
  expired: { type: "needs-attention", label: "Sign in again" },
  error: { type: "needs-attention", label: "Needs attention" },
};

export const getServerStatus = ({ status, tools }: McpServerRecord): ServiceStatus =>
  status === "connected" && tools.some(({ changedSinceAllowed }) => changedSinceAllowed)
    ? { type: "needs-attention", label: "Review changes" }
    : SERVER_STATUS[status];

/** The other problems pass without a new sign-in. */
export const needsSignIn = ({ status }: McpServerRecord) => status === "expired";

type ConnectedItem =
  | { type: "synced"; id: string; service: SyncedServiceInfo; status: ServiceStatus | null }
  | { type: "server"; id: string; server: McpServerRecord; status: ServiceStatus | null };

/**
 * One service in the list. Each app draws every type in a `switch` without a `default`, so that a new
 * type does not compile until each app draws it. `status` is null when there is nothing to say.
 */
export type ServiceItem =
  | ConnectedItem
  | { type: "entry"; id: string; entry: McpCatalogEntry }
  | { type: "custom"; id: string };

type ServicesFacts = {
  /** Undefined until they are loaded, and then their services are in neither group. */
  integrations: readonly IntegrationRecord[] | undefined;
  servers: readonly McpServerRecord[] | undefined;
  canConnect: boolean;
};

export function getServices({ integrations, servers, canConnect }: ServicesFacts) {
  const connected: ConnectedItem[] = [];
  const available: Array<{ name: string; item: ServiceItem }> = [];

  for (const service of integrations ? syncedServices : []) {
    const id = service.type;
    const status = getSyncedStatus(integrations?.find(({ type }) => type === id));
    if (status) {
      connected.push({ type: "synced", id, service, status: hideConnected(status) });
    } else {
      available.push({ name: service.name, item: { type: "synced", id, service, status } });
    }
  }
  for (const server of servers ?? []) {
    connected.push({
      type: "server",
      id: server.id,
      server,
      status: hideConnected(getServerStatus(server)),
    });
  }
  if (!servers || !canConnect) {
    return { connected, available: sortByName(available) };
  }
  for (const entry of mcpCatalog) {
    if (!servers.some(({ catalogId }) => catalogId === entry.id)) {
      available.push({ name: entry.name, item: { type: "entry", id: entry.id, entry } });
    }
  }
  return {
    connected,
    available: [...sortByName(available), { type: "custom" as const, id: "custom" }],
  };
}

/** The group says already that it is connected. */
const hideConnected = (status: ServiceStatus) => (status.type === "connected" ? null : status);

const sortByName = (items: Array<{ name: string; item: ServiceItem }>) =>
  // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
  [...items].sort((one, other) => one.name.localeCompare(other.name)).map(({ item }) => item);

/** What the last import left to say. Only `failed` is an error: a note can come with a good import. */
export function getSyncProblem({ status, lastSyncError }: IntegrationRecord, error: Error | null) {
  if (lastSyncError !== null && status !== "error") {
    return { type: "note" as const, text: lastSyncError };
  }
  const failure = lastSyncError ?? error;
  return failure === null ? null : { type: "failed" as const, error: failure };
}

export const TOOL_APPROVALS = [
  { value: "ask", label: "Ask" },
  { value: "allow", label: "Always allow" },
] as const;
