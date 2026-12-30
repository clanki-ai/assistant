import { type ReactElement, useEffect, useEffectEvent, useState } from "react";
import { Text, View } from "react-native";

import { getServerStatus } from "@clanki/client/connections";
import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery, refreshMcpServers } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getContinueMessage, getServerCard, type ServerCard } from "@clanki/client/server-offer";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { McpConnectForm } from "#/components/mcp-connect-form.tsx";
import { McpAccess, McpSignIn } from "#/components/mcp-sign-in.tsx";
import { ServiceIcon } from "#/components/service-icon.tsx";
import { connectMcpServer, signInAgain } from "#/lib/mcp-sign-in.ts";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const REFRESH_MS = 5_000;

type ServerOfferCardProps = {
  chatId: string;
  offered: string;
  /** Whether nothing came after the answer with this card. */
  isLatest: boolean;
  isAnswering: boolean;
};

export function ServerOfferCard({ chatId, offered, isLatest, isAnswering }: ServerOfferCardProps) {
  const colors = useColors();
  const { data: servers, error } = useScreenQuery(mcpServersQuery());
  const [addedId, setAddedId] = useState<string | null>(null);
  const card = getServerCard({ offered, addedId, servers, isLatest, isAnswering });

  const refresh = useMutation(refreshMcpServers);
  const refreshNow = useEffectEvent(() => refresh.run());
  const isWaiting = useIsOnScreen() && isLatest && card.type !== "connected";
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- nothing tells the phone when the user connects it on the computer instead
  useEffect(() => {
    const interval = isWaiting ? setInterval(refreshNow, REFRESH_MS) : undefined;
    return () => clearInterval(interval);
  }, [isWaiting]);

  if (card.type === "hidden") {
    return null;
  }
  return (
    <View
      style={{
        gap: 12,
        padding: 14,
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {card.type === "loading" && error ? null : (
        <CardState card={card} chatId={chatId} onAdded={({ id }) => setAddedId(id)} />
      )}
      <ErrorAlert
        title={servers ? "Could not refresh the connections" : "Could not load the connections"}
        error={error}
      />
    </View>
  );
}

function CardState({
  card,
  chatId,
  onAdded,
}: {
  card: Exclude<ServerCard, { type: "hidden" }>;
  chatId: string;
  onAdded: (server: McpServerRecord) => void;
}): ReactElement {
  switch (card.type) {
    case "loading":
      return <BodyText isMuted>Loading…</BodyText>;
    case "address-form":
      return (
        <>
          <Title name="Custom MCP server" />
          <McpConnectForm onConnected={onAdded} />
        </>
      );
    case "connect": {
      const { id, name, description } = card.entry;
      return (
        <>
          <Title icon={<ServiceIcon id={id} name={name} />} name={name} description={description} />
          <McpSignIn
            name={name}
            catalogId={id}
            label="Connect"
            write={connectMcpServer({ catalogId: id })}
          />
        </>
      );
    }
    case "sign-in-again": {
      const { id, name, host, catalogId, lastError } = card.server;
      return (
        <>
          <Title icon={<ServiceIcon id={catalogId} name={name} />} name={name} description={host} />
          <ErrorAlert title="Clanki cannot use this service now" error={lastError} />
          <McpSignIn
            name={name}
            catalogId={catalogId}
            label="Sign in again"
            write={signInAgain(id)}
          />
        </>
      );
    }
    case "connected": {
      const { name, catalogId } = card.server;
      return (
        <>
          <Title
            icon={<ServiceIcon id={catalogId} name={name} />}
            name={name}
            description={getServerStatus(card.server).label}
          />
          <McpAccess server={card.server} />
          {card.canContinue ? <Continue server={card.server} chatId={chatId} /> : null}
        </>
      );
    }
    case "gone":
      return <BodyText isMuted>This service is not connected any more.</BodyText>;
  }
}

function Title({
  icon,
  name,
  description,
}: {
  icon?: ReactElement;
  name: string;
  description?: string;
}) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      {icon}
      <View style={{ flex: 1, gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}
        >
          {name}
        </Text>
        {description === undefined ? null : <BodyText isMuted>{description}</BodyText>}
      </View>
    </View>
  );
}

function Continue({ server, chatId }: { server: McpServerRecord; chatId: string }) {
  const send = useMutation(sendMessage);
  return (
    <>
      <Button
        label="Continue"
        isPrimary
        isSmall
        isDisabled={send.isPending}
        onPress={() => send.run({ chatId, message: getContinueMessage(server) })}
      />
      <ErrorAlert title="Could not send the message" error={send.error} />
    </>
  );
}
