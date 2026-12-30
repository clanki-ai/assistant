import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactElement, useState } from "react";
import { ActivityIndicator } from "react-native";

import { getServerStatus, needsSignIn, TOOL_APPROVALS } from "@clanki/client/connections";
import {
  disconnectMcpServer,
  mcpServersQuery,
  renameMcpServer,
  setMcpToolApproval,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getServerOffer, type ServerOffer } from "@clanki/client/server-offer";
import { groupTools, type ToolGroup } from "@clanki/client/tool-groups";
import { getToolLabels } from "@clanki/client/tool-labels";
import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { McpAccess, McpSignIn } from "#/components/mcp-sign-in.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { askName, choose as chooseFrom, confirm } from "#/lib/ask.ts";
import { connectMcpServer, signInAgain } from "#/lib/mcp-sign-in.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Of a connected server, or of one in the catalog, which becomes a connected one here. */
export default function McpServerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: servers, error, reload, isReloading } = useScreenQuery(mcpServersQuery());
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
        isRetrying={isReloading}
        onRetry={reload}
      />
      {offer ? <Service offer={offer} /> : null}
    </Page>
  );
}

function Service({ offer }: { offer: ServerOffer }): ReactElement {
  switch (offer.type) {
    case "added":
      return <Server server={offer.server} />;
    case "available": {
      const { id, name, description } = offer.entry;
      return (
        <>
          <BodyText isMuted>{description}</BodyText>
          <McpSignIn
            name={name}
            catalogId={id}
            label="Connect"
            write={connectMcpServer({ catalogId: id })}
          />
        </>
      );
    }
    case "gone":
      return <BodyText isMuted>This service is not connected any more.</BodyText>;
  }
}

function Server({ server }: { server: McpServerRecord }) {
  const { id, name, host, catalogId, lastError } = server;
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
        <InfoRow title="Status" value={getServerStatus(server).label} />
      </RowGroup>
      <McpSignIn
        name={name}
        catalogId={catalogId}
        label="Sign in again"
        isPrimary={needsSignIn(server)}
        write={signInAgain(id)}
      />
      <McpAccess server={server} />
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

function Tools({ server }: { server: McpServerRecord }) {
  const groups = groupTools(server);
  return groups.length === 0 ? (
    <BodyText isMuted>It offers nothing that the assistant can use.</BodyText>
  ) : (
    groups.map((group) => <ToolGroupList key={group.title} server={server} group={group} />)
  );
}

function ToolGroupList({
  server: { id, tools: allTools },
  group: { title, description, tools, change: groupChange },
}: {
  server: McpServerRecord;
  group: ToolGroup;
}) {
  const change = useMutation(setMcpToolApproval);
  const [wanted, setWanted] = useState<McpToolApproval | null>(null);
  const labels = getToolLabels(allTools.map(({ name }) => name));
  const [failed, ...others] = wanted?.names ?? [];
  const choose = (body: McpToolApproval) => {
    setWanted(body);
    change.run({ id, ...body });
  };
  const changeGroup = ({ body, label, warning }: NonNullable<ToolGroup["change"]>) =>
    warning
      ? confirm({
          title: warning.title,
          message: warning.text,
          action: label,
          onConfirm: () => choose(body),
        })
      : choose(body);

  return (
    <Section title={title}>
      <RowGroup>
        {tools.map(({ name, description: text, approval, changedSinceAllowed }) => {
          const label = labels.get(name) ?? name;
          const isWanted = wanted?.names.includes(name) === true;
          const current = change.isPending && isWanted ? wanted.approval : approval;
          return (
            <ActionRow
              key={name}
              title={label}
              detail={text ?? undefined}
              detailLines={2}
              value={
                changedSinceAllowed
                  ? "Changed, choose again"
                  : TOOL_APPROVALS.find(({ value }) => value === current)?.label
              }
              isAlert={changedSinceAllowed}
              isDisabled={change.isPending}
              onPress={() =>
                chooseFrom(label, TOOL_APPROVALS, (next) =>
                  choose({ names: [name], approval: next }),
                )
              }
            />
          );
        })}
      </RowGroup>
      {groupChange ? (
        <RowGroup>
          <ActionRow
            title={groupChange.label}
            isDisabled={change.isPending}
            onPress={() => changeGroup(groupChange)}
          />
        </RowGroup>
      ) : null}
      <ErrorAlert
        title={
          others.length > 0
            ? "Could not change these"
            : `Could not change “${labels.get(failed ?? "") ?? ""}”`
        }
        error={change.error}
      />
      <BodyText isMuted>{description}</BodyText>
    </Section>
  );
}
