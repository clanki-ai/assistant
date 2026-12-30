import { Stack, useRouter } from "expo-router";
import { type ReactElement, useEffect, useEffectEvent, useState } from "react";
import { ActivityIndicator } from "react-native";

import { getServices, type ServiceItem, type ServiceStatus } from "@clanki/client/connections";
import { integrationsQuery } from "@clanki/client/data/integrations";
import { checkMcpServers, mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { ServiceIcon } from "#/components/service-icon.tsx";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const describeStatus = (status: ServiceStatus | null) =>
  status ? { value: status.label, isAlert: status.type === "needs-attention" } : null;

export default function ServicesScreen() {
  const isOnScreen = useIsOnScreen();
  const { data: integrations, error: syncedError, ...synced } = useScreenQuery(integrationsQuery());
  const { data: servers, error: serversError, ...mcp } = useScreenQuery(mcpServersQuery());
  const check = useMutation(checkMcpServers);
  const [search, setSearch] = useState("");
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the servers for the state of now
  useEffect(() => {
    if (isOnScreen) {
      checkNow();
    }
  }, [isOnScreen]);

  const services = getServices({ integrations, servers, canConnect: true, search });

  return (
    <Page>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search services",
            autoCapitalize: "none",
            hideWhenScrolling: false,
            onChangeText: ({ nativeEvent }) => setSearch(nativeEvent.text),
          },
        }}
      />
      <LoadError
        title={
          integrations ? "Could not refresh Gmail and iCloud" : "Could not load Gmail and iCloud"
        }
        error={syncedError}
        isRetrying={synced.isReloading}
        onRetry={synced.reload}
      />
      <LoadError
        title={servers ? "Could not refresh the connections" : "Could not load the connections"}
        error={serversError}
        isRetrying={mcp.isReloading}
        onRetry={mcp.reload}
      />
      <ErrorAlert
        title="Could not check the connections"
        error={serversError ? null : check.error}
      />
      {(!integrations && !syncedError) || (!servers && !serversError) ? (
        <ActivityIndicator accessibilityLabel="Loading your services" />
      ) : null}
      {services.connected.length > 0 ? (
        <Section title="Connected">
          <RowGroup>
            {services.connected.map((item) => (
              <ServiceRow key={item.id} item={item} />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      {services.available.map(({ title, items }) => (
        <Section key={title} title={title}>
          <RowGroup>
            {items.map((item) => (
              <ServiceRow key={item.id} item={item} />
            ))}
          </RowGroup>
        </Section>
      ))}
    </Page>
  );
}

function ServiceRow({ item }: { item: ServiceItem }): ReactElement {
  const router = useRouter();
  const openServer = (id: string) =>
    router.push({ pathname: "/settings/services/mcp/[id]", params: { id } });
  switch (item.type) {
    case "synced": {
      const { type, name, summary } = item.service;
      return (
        <ActionRow
          isLink
          image={<ServiceIcon id={type} name={name} />}
          title={name}
          detail={summary}
          {...describeStatus(item.status)}
          onPress={() =>
            router.push({ pathname: "/settings/services/synced/[type]", params: { type } })
          }
        />
      );
    }
    case "server": {
      const { id, catalogId, name, host } = item.server;
      return (
        <ActionRow
          isLink
          image={<ServiceIcon id={catalogId} name={name} />}
          title={name}
          detail={host}
          {...describeStatus(item.status)}
          onPress={() => openServer(id)}
        />
      );
    }
    case "entry": {
      const { id, name, description } = item.entry;
      return (
        <ActionRow
          isLink
          image={<ServiceIcon id={id} name={name} />}
          title={name}
          detail={description}
          onPress={() => openServer(id)}
        />
      );
    }
    case "custom":
      return (
        <ActionRow
          isLink
          icon="plus"
          title="Custom server"
          detail="Add an MCP server"
          onPress={() => router.push("/settings/services/custom")}
        />
      );
  }
}
