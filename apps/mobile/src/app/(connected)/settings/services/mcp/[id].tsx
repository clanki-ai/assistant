import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator } from "react-native";

import {
  disconnectMcpServer,
  mcpServersQuery,
  reloadMcpServers,
  renameMcpServer,
  setMcpToolApproval,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getServerOffer } from "@clanki/client/server-offer";
import { getToolLabels } from "@clanki/client/tool-labels";
import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { McpAccess, McpSignIn } from "#/components/mcp-sign-in.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { askName, choose, confirm } from "#/lib/ask.ts";
import { connectMcpServer, signInAgain } from "#/lib/mcp-sign-in.ts";
import { describeServer } from "#/lib/services.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Of a connected server, or of one in the catalog, which becomes a connected one here. */
export default function McpServerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: servers, error } = useScreenQuery(mcpServersQuery());
  const reload = useMutation(reloadMcpServers);
  const offer = servers && getServerOffer(id, servers);
  const title =
    offer?.type === "added"
      ? offer.server.name
      : offer?.type === "available"
        ? offer.entry.name
        : "";

  return (
    <Page>
      <Stack.Screen options={{ title }} />
      {!servers && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title={servers ? "Could not refresh this service" : "Could not load this service"}
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {offer?.type === "available" ? (
        <>
          <BodyText isMuted>{offer.entry.description}</BodyText>
          <McpSignIn
            name={offer.entry.name}
            catalogId={offer.entry.id}
            label="Connect"
            write={connectMcpServer({ catalogId: offer.entry.id })}
          />
        </>
      ) : null}
      {offer?.type === "added" ? <Server server={offer.server} /> : null}
      {offer?.type === "gone" ? (
        <BodyText isMuted>This service is not connected any more.</BodyText>
      ) : null}
    </Page>
  );
}

function Server({ server }: { server: McpServerRecord }) {
  const { id, name, host, catalogId, status, lastError } = server;
  const router = useRouter();
  const rename = useMutation(renameMcpServer);
  const disconnect = useMutation(disconnectMcpServer);

  return (
    <>
      <ErrorAlert title={`Clanki cannot use ${name} now`} error={lastError} />
      <ErrorAlert title="Could not change the name" error={rename.error} />
      <RowGroup>
        <ActionRow
          title="Name"
          value={name}
          isDisabled={rename.isPending}
          onPress={() =>
            askName({
              title: "Change the name",
              action: "Save",
              current: name,
              onName: (next) => rename.run({ id, name: next }),
            })
          }
        />
        <InfoRow title="Address" detail={host} />
        <InfoRow title="Status" value={describeServer(server)?.value ?? "Connected"} />
      </RowGroup>
      <McpSignIn
        name={name}
        catalogId={catalogId}
        label="Sign in again"
        isPrimary={status !== "connected"}
        write={signInAgain(id)}
      />
      {status === "connected" ? <McpAccess server={server} /> : null}
      <Tools server={server} />
      <ErrorAlert title={`Could not disconnect ${name}`} error={disconnect.error} />
      <RowGroup>
        <ActionRow
          isDestructive
          title={disconnect.isPending ? "Disconnecting…" : "Disconnect"}
          isDisabled={disconnect.isPending}
          onPress={() =>
            confirm({
              title: `Disconnect ${name}?`,
              message: "To use it again, you have to sign in again.",
              action: "Disconnect",
              onConfirm: () => disconnect.run(id, { onSuccess: () => router.back() }),
            })
          }
        />
      </RowGroup>
    </>
  );
}

const APPROVALS = [
  { value: "ask", label: "Ask" },
  { value: "allow", label: "Always allow" },
] as const;

function Tools({ server: { id, tools } }: { server: McpServerRecord }) {
  const change = useMutation(setMcpToolApproval);
  const [wanted, setWanted] = useState<McpToolApproval | null>(null);
  const labels = getToolLabels(tools.map(({ name }) => name));

  return (
    <Section title="What it can do">
      {tools.length === 0 ? (
        <BodyText isMuted>It offers nothing that the assistant can use.</BodyText>
      ) : (
        <>
          <RowGroup>
            {tools.map(({ name, description, approval, changedSinceAllowed }) => {
              const label = labels.get(name) ?? name;
              const current =
                change.isPending && wanted?.name === name ? wanted.approval : approval;
              return (
                <ActionRow
                  key={name}
                  title={label}
                  detail={description ?? undefined}
                  detailLines={2}
                  value={
                    changedSinceAllowed
                      ? "Changed, choose again"
                      : APPROVALS.find(({ value }) => value === current)?.label
                  }
                  isAlert={changedSinceAllowed}
                  isDisabled={change.isPending}
                  onPress={() =>
                    choose(label, APPROVALS, (next) => {
                      setWanted({ name, approval: next });
                      change.run({ id, name, approval: next });
                    })
                  }
                />
              );
            })}
          </RowGroup>
          <ErrorAlert
            title={`Could not change “${labels.get(wanted?.name ?? "") ?? ""}”`}
            error={change.error}
          />
          <BodyText isMuted>Choose what the assistant can do without asking you first.</BodyText>
        </>
      )}
    </Section>
  );
}
