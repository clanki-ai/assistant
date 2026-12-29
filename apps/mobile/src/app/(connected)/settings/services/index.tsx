import { useRouter } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { ActivityIndicator } from "react-native";

import { integrationsQuery, reloadIntegrations } from "@clanki/client/data/integrations";
import {
  checkMcpServers,
  mcpServersQuery,
  reloadMcpServers,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { syncedServices, type SyncedServiceInfo } from "@clanki/client/synced-services";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LetterTile } from "#/components/letter-tile.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { describeServer, describeSynced, isConnected, SYNCED_ICONS } from "#/lib/services.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function ServicesScreen() {
  const router = useRouter();
  const isOnScreen = useIsOnScreen();
  const { data: integrations, error: syncedError } = useScreenQuery(integrationsQuery());
  const { data: servers, error: serversError } = useScreenQuery(mcpServersQuery());
  const reloadSynced = useMutation(reloadIntegrations);
  const reloadServers = useMutation(reloadMcpServers);
  const check = useMutation(checkMcpServers);
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the servers for the state of now
  useEffect(() => {
    if (isOnScreen) {
      checkNow();
    }
  }, [isOnScreen]);

  const find = ({ type }: SyncedServiceInfo) =>
    integrations?.find((integration) => integration.type === type);
  const showSynced = (service: SyncedServiceInfo) => ({
    name: service.name,
    row: (
      <ActionRow
        key={service.type}
        isLink
        icon={SYNCED_ICONS[service.type]}
        title={service.name}
        detail={service.summary}
        {...describeSynced(find(service))}
        onPress={() =>
          router.push({
            pathname: "/settings/services/synced/[type]",
            params: { type: service.type },
          })
        }
      />
    ),
  });
  const openServer = (id: string) =>
    router.push({ pathname: "/settings/services/mcp/[id]", params: { id } });

  const connected = [
    ...syncedServices
      .filter((service) => isConnected(find(service)))
      .map((service) => showSynced(service)),
    ...(servers?.map((server) => ({
      name: server.name,
      row: (
        <ActionRow
          key={server.id}
          isLink
          image={<LetterTile name={server.name} />}
          title={server.name}
          detail={server.host}
          {...describeServer(server)}
          onPress={() => openServer(server.id)}
        />
      ),
    })) ?? []),
  ];
  const allAvailable = [
    ...(integrations
      ? syncedServices
          .filter((service) => !isConnected(find(service)))
          .map((service) => showSynced(service))
      : []),
    ...(servers
      ? mcpCatalog
          .filter(({ id }) => !servers.some(({ catalogId }) => catalogId === id))
          .map(({ id, name, description }) => ({
            name,
            row: (
              <ActionRow
                key={id}
                isLink
                image={<LetterTile name={name} />}
                title={name}
                detail={description}
                onPress={() => openServer(id)}
              />
            ),
          }))
      : []),
  ];
  // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
  const available = [...allAvailable].sort((one, other) => one.name.localeCompare(other.name));

  return (
    <Page>
      <LoadError
        title={
          integrations ? "Could not refresh Gmail and iCloud" : "Could not load Gmail and iCloud"
        }
        error={syncedError}
        isRetrying={reloadSynced.isPending}
        onRetry={reloadSynced.run}
      />
      <LoadError
        title={
          servers
            ? "Could not refresh the connected services"
            : "Could not load the connected services"
        }
        error={serversError}
        isRetrying={reloadServers.isPending}
        onRetry={reloadServers.run}
      />
      <ErrorAlert
        title="Could not check the connected services"
        error={serversError ? null : check.error}
      />
      {(!integrations && !syncedError) || (!servers && !serversError) ? (
        <ActivityIndicator accessibilityLabel="Loading your services" />
      ) : null}
      {connected.length > 0 ? (
        <Section title="Connected">
          <RowGroup>{connected.map(({ row }) => row)}</RowGroup>
        </Section>
      ) : null}
      {available.length > 0 || servers ? (
        <Section title="Available">
          <RowGroup>
            {available.map(({ row }) => row)}
            {servers ? (
              <ActionRow
                isLink
                icon="plus"
                title="Custom server"
                detail="Add an MCP server"
                onPress={() => router.push("/settings/services/custom")}
              />
            ) : null}
          </RowGroup>
        </Section>
      ) : null}
    </Page>
  );
}
