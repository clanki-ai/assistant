import { getRouteApi } from "@tanstack/react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { type ReactElement, type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { canConnectServers, getServices, type ServiceItem } from "@clanki/client/connections";
import { integrationsQuery } from "@clanki/client/data/integrations";
import { checkMcpServers, mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import type { SyncedServiceInfo } from "@clanki/client/synced-services";
import type { McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SyncedServiceDetails, SyncedServiceItem } from "#/components/settings/SyncedService.tsx";
import {
  IconTile,
  IntegrationGroup,
  IntegrationItem,
} from "#/components/settings/IntegrationItem.tsx";
import { McpConnectEntry } from "#/components/settings/McpConnectEntry.tsx";
import { McpConnectForm } from "#/components/settings/McpConnectForm.tsx";
import { McpServerItem, McpServerDetails } from "#/components/settings/McpServer.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import { useMcpConnect } from "#/lib/mcp-sign-in.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const route = getRouteApi("/_authenticated");

type Opened =
  | { type: "synced"; service: SyncedServiceInfo }
  | { type: "custom" }
  | { type: "entry"; entry: McpCatalogEntry }
  | { type: "server"; id: string };

export function IntegrationsSection() {
  const { session } = route.useRouteContext();
  const canConnect = canConnectServers(session.kind);
  const { data: integrations, ...synced } = useQuery(integrationsQuery());
  const { data: servers, ...mcp } = useQuery(mcpServersQuery());
  const check = useMutation(checkMcpServers);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [search, setSearch] = useState("");
  const connect = useMcpConnect(({ id }) => setOpened({ type: "server", id }));
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the servers for the state of now
  useEffect(() => {
    checkNow();
  }, []);

  const findSynced = ({ type }: SyncedServiceInfo) =>
    integrations?.find((integration) => integration.type === type);
  const server =
    opened?.type === "server" ? servers?.find(({ id }) => id === opened.id) : undefined;
  const services = getServices({ integrations, servers, canConnect, search });
  const close = () => setOpened(null);
  const open = (next: Opened) => {
    setOpened(next);
    if (next.type === "entry") {
      connect.start({ catalogId: next.entry.id });
    }
  };

  const syncedProblem = (
    <ErrorAlert
      title={
        integrations ? "Could not refresh Gmail and iCloud" : "Could not load Gmail and iCloud"
      }
      error={synced.error}
      action={<RetryButton isBusy={synced.isLoading} onRetry={synced.reload} />}
    />
  );
  const serverProblems = (
    <>
      <ErrorAlert
        title={servers ? "Could not refresh the connections" : "Could not load the connections"}
        error={mcp.error}
        action={<RetryButton isBusy={mcp.isLoading} onRetry={mcp.reload} />}
      />
      <ErrorAlert title="Could not check the connections" error={mcp.error ? null : check.error} />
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
        <McpServerDetails server={server} canSignIn={canConnect} onDisconnected={close} />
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
      {canConnect ? (
        <Input
          type="search"
          aria-label="Search services"
          placeholder="Search services…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      {services.connected.length > 0 ? (
        <IntegrationGroup title="Connected">
          {services.connected.map((item) => (
            <Service key={item.id} item={item} onOpen={open} />
          ))}
        </IntegrationGroup>
      ) : null}
      {services.available.map(({ title, items }) => (
        <IntegrationGroup key={title} title={title}>
          {items.map((item) => (
            <Service key={item.id} item={item} onOpen={open} />
          ))}
        </IntegrationGroup>
      ))}
      {canConnect ? null : (
        <p className="m-0 text-sm text-muted-foreground">
          To connect other services or an MCP server, open the Clanki app on your computer or phone.
        </p>
      )}
    </>
  );
}

function Service({
  item,
  onOpen,
}: {
  item: ServiceItem;
  onOpen: (opened: Opened) => void;
}): ReactElement {
  switch (item.type) {
    case "synced": {
      const { service, status } = item;
      return (
        <SyncedServiceItem
          service={service}
          status={status}
          onOpen={() => onOpen({ type: "synced", service })}
        />
      );
    }
    case "server": {
      const { id, server, status } = item;
      return (
        <McpServerItem
          server={server}
          status={status}
          onOpen={() => onOpen({ type: "server", id })}
        />
      );
    }
    case "entry": {
      const { id, entry } = item;
      return (
        <IntegrationItem
          icon={<ServiceIcon id={id} name={entry.name} />}
          name={entry.name}
          description={entry.description}
          onOpen={() => onOpen({ type: "entry", entry })}
        />
      );
    }
    case "custom":
      return (
        <IntegrationItem
          icon={
            <IconTile>
              <Plus className="size-5" aria-hidden />
            </IconTile>
          }
          name="Custom server"
          description="Add an MCP server"
          onOpen={() => onOpen({ type: "custom" })}
        />
      );
  }
}

function RetryButton({ isBusy, onRetry }: { isBusy: boolean; onRetry: () => void }) {
  return (
    <Button size="sm" variant="outline" disabled={isBusy} onClick={onRetry}>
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
