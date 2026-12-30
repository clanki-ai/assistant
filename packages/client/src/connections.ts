import type { Device } from "@clanki/contracts/api/devices";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import {
  mcpCatalog,
  type McpCatalogEntry,
  type ServiceGroup,
} from "@clanki/contracts/integrations/mcp-catalog";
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

/** In the order of the list. */
const GROUPS: ReadonlyArray<{ id: ServiceGroup; title: string }> = [
  { id: "schedule", title: "Mail, calendar and meetings" },
  { id: "tasks", title: "Tasks and projects" },
  { id: "notes", title: "Notes and documents" },
  { id: "home", title: "Smart home" },
];

type ServicesFacts = {
  /** Undefined until they are loaded, and then their services are in neither group. */
  integrations: readonly IntegrationRecord[] | undefined;
  servers: readonly McpServerRecord[] | undefined;
  canConnect: boolean;
  /** What the user typed to find a service. */
  search?: string;
};

export function getServices({ integrations, servers, canConnect, search = "" }: ServicesFacts) {
  const wanted = search.trim().toLowerCase();
  const isWanted = (...texts: string[]) => texts.join(" ").toLowerCase().includes(wanted);
  const connected: ConnectedItem[] = [];
  const offers: Array<{ name: string; about: string; group: ServiceGroup; item: ServiceItem }> = [];

  for (const service of integrations ? syncedServices : []) {
    const { type: id, name, summary: about, group } = service;
    const status = getSyncedStatus(integrations?.find(({ type }) => type === id));
    if (!status) {
      offers.push({ name, about, group, item: { type: "synced", id, service, status } });
    } else if (isWanted(name, about)) {
      connected.push({ type: "synced", id, service, status: hideConnected(status) });
    }
  }
  for (const server of servers ?? []) {
    if (isWanted(server.name, server.host)) {
      const status = hideConnected(getServerStatus(server));
      connected.push({ type: "server", id: server.id, server, status });
    }
  }
  const canAdd = servers !== undefined && canConnect;
  for (const entry of canAdd ? mcpCatalog : []) {
    if (!servers?.some(({ catalogId }) => catalogId === entry.id)) {
      const { id, name, description: about, group } = entry;
      offers.push({ name, about, group, item: { type: "entry", id, entry } });
    }
  }

  const available: Array<{ title: string; items: ServiceItem[] }> = GROUPS.map(({ id, title }) => ({
    title,
    items: sortByName(
      offers.filter(({ name, about, group }) => group === id && isWanted(name, about)),
    ),
  })).filter(({ items }) => items.length > 0);
  // Whatever the user searches for, because it is what is left when no service matches.
  if (canAdd) {
    available.push({ title: "Not in the list?", items: [{ type: "custom", id: "custom" }] });
  }
  return { connected, available };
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
