import { getRouteApi } from "@tanstack/react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { integrationsQuery, refreshIntegrations } from "@clanki/client/data/integrations";
import {
  checkMcpServers,
  mcpServersQuery,
  refreshMcpServers,
} from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import { mcpCatalog, type McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SyncedServiceDetails, SyncedServiceItem } from "#/components/settings/SyncedService.tsx";
import { syncedServices, type SyncedServiceInfo } from "#/components/settings/synced-services.ts";
import {
  IconTile,
  IntegrationGroup,
  IntegrationItem,
  LetterTile,
} from "#/components/settings/IntegrationItem.tsx";
import { McpConnectEntry } from "#/components/settings/McpConnectEntry.tsx";
import { McpConnectForm } from "#/components/settings/McpConnectForm.tsx";
import { McpServerItem, McpServerDetails } from "#/components/settings/McpServer.tsx";
import { useMcpConnect } from "#/lib/mcp-sign-in.ts";
import { Button } from "@/components/ui/button";

const route = getRouteApi("/_authenticated");

type Opened =
  | { type: "synced"; service: SyncedServiceInfo }
  | { type: "custom" }
  | { type: "entry"; entry: McpCatalogEntry }
  | { type: "server"; id: string };

export function IntegrationsSection() {
  const { session } = route.useRouteContext();
  const isDesktop = session.kind === "desktop";
  const { data: integrations, ...synced } = useQuery(integrationsQuery());
  const { data: servers, ...mcp } = useQuery(mcpServersQuery());
  const refreshSynced = useMutation(refreshIntegrations);
  const refreshServers = useMutation(refreshMcpServers);
  const check = useMutation(checkMcpServers);
  const [opened, setOpened] = useState<Opened | null>(null);
  const connect = useMcpConnect(({ id }) => setOpened({ type: "server", id }));
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the servers for the state of now
  useEffect(() => {
    checkNow();
  }, []);

  const findSynced = ({ type }: SyncedServiceInfo) =>
    integrations?.find((integration) => integration.type === type);
  const isConnected = (service: SyncedServiceInfo) =>
    (findSynced(service)?.status ?? "disconnected") !== "disconnected";
  const connectedServices = syncedServices.filter((service) => isConnected(service));
  const server =
    opened?.type === "server" ? servers?.find(({ id }) => id === opened.id) : undefined;
  const hasServers = servers !== undefined && servers.length > 0;
  const entries =
    isDesktop && servers
      ? mcpCatalog.filter(({ id }) => !servers.some(({ catalogId }) => catalogId === id))
      : [];
  const close = () => setOpened(null);
  const showSynced = (service: SyncedServiceInfo) => (
    <SyncedServiceItem
      key={service.type}
      service={service}
      integration={findSynced(service)}
      onOpen={() => setOpened({ type: "synced", service })}
    />
  );
  const availableServices = integrations
    ? syncedServices.filter((service) => !isConnected(service))
    : [];
  const available = [
    ...availableServices.map((service) => ({ name: service.name, item: showSynced(service) })),
    ...entries.map((entry) => ({
      name: entry.name,
      item: (
        <IntegrationItem
          key={entry.id}
          icon={<LetterTile name={entry.name} />}
          name={entry.name}
          description={entry.description}
          onOpen={() => {
            setOpened({ type: "entry", entry });
            connect.start({ catalogId: entry.id });
          }}
        />
      ),
    })),
  ].toSorted((one, other) => one.name.localeCompare(other.name));

  const syncedProblem = (
    <ErrorAlert
      title={
        integrations ? "Could not refresh Gmail and iCloud" : "Could not load Gmail and iCloud"
      }
      error={synced.error}
      action={<RetryButton isBusy={synced.isLoading} onRetry={refreshSynced.run} />}
    />
  );
  const serverProblems = (
    <>
      <ErrorAlert
        title={
          servers
            ? "Could not refresh the connected services"
            : "Could not load the connected services"
        }
        error={mcp.error}
        action={<RetryButton isBusy={mcp.isLoading} onRetry={refreshServers.run} />}
      />
      <ErrorAlert title="Could not check the connected services" error={check.error} />
    </>
  );

  if (opened?.type === "synced" && integrations) {
    return (
      <Details onBack={close}>
        {syncedProblem}
        <SyncedServiceDetails service={opened.service} integration={findSynced(opened.service)} />
      </Details>
    );
  }
  if (opened?.type === "custom") {
    return (
      <Details onBack={close}>
        <McpConnectForm onConnected={({ id }) => setOpened({ type: "server", id })} />
      </Details>
    );
  }
  if (opened?.type === "entry") {
    return (
      <Details
        onBack={() => {
          connect.reset();
          close();
        }}
      >
        <McpConnectEntry entry={opened.entry} connect={connect} />
      </Details>
    );
  }
  if (server) {
    return (
      <Details onBack={close}>
        {serverProblems}
        <McpServerDetails server={server} canSignIn={isDesktop} onDisconnected={close} />
      </Details>
    );
  }
  return (
    <>
      {syncedProblem}
      {serverProblems}
      {(!integrations && !synced.error) || (!servers && !mcp.error) ? (
        <CollectionStatusCard message="Loading your services…" />
      ) : null}
      {connectedServices.length > 0 || hasServers ? (
        <IntegrationGroup title="Connected">
          {connectedServices.map((service) => showSynced(service))}
          {servers?.map((connected) => (
            <McpServerItem
              key={connected.id}
              server={connected}
              onOpen={() => setOpened({ type: "server", id: connected.id })}
            />
          ))}
        </IntegrationGroup>
      ) : null}
      {availableServices.length > 0 || isDesktop ? (
        <IntegrationGroup title="Available">
          {available.map(({ item }) => item)}
          {isDesktop ? (
            <IntegrationItem
              icon={
                <IconTile>
                  <Plus className="size-5" aria-hidden />
                </IconTile>
              }
              name="Custom server"
              description="Add an MCP server"
              onOpen={() => setOpened({ type: "custom" })}
            />
          ) : null}
        </IntegrationGroup>
      ) : null}
      {isDesktop ? null : (
        <p className="m-0 text-sm text-muted-foreground">
          To connect other services or an MCP server, open the Clanki app on the computer that runs
          Clanki.
        </p>
      )}
    </>
  );
}

function RetryButton({ isBusy, onRetry }: { isBusy: boolean; onRetry: () => void }) {
  return (
    <Button size="sm" variant="outline" disabled={isBusy} onClick={() => onRetry()}>
      Try again
    </Button>
  );
}

function Details({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <>
      <Button size="sm" variant="ghost" className="-ml-2 self-start" onClick={onBack}>
        <ArrowLeft aria-hidden />
        All services
      </Button>
      {children}
    </>
  );
}
