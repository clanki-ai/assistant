import { useEffect, useEffectEvent, useState } from "react";
import { Text, View } from "react-native";

import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery, refreshMcpServers } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import {
  getContinueMessage,
  getServerOffer,
  isOver,
  type ServerOffer,
} from "@clanki/client/server-offer";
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
  const send = useMutation(sendMessage);
  /** Only a custom server needs this, because nothing else says which one the user added here. */
  const [addedId, setAddedId] = useState<string | null>(null);
  const offer = servers && getServerOffer(addedId ?? offered, servers);
  const connected =
    offer?.type === "added" && offer.server.status === "connected" ? offer.server : null;

  const refresh = useMutation(refreshMcpServers);
  const refreshNow = useEffectEvent(() => refresh.run());
  const isWaiting = useIsOnScreen() && isLatest && connected === null;
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- nothing tells the phone when the user connects it on the computer instead
  useEffect(() => {
    const interval = isWaiting ? setInterval(refreshNow, REFRESH_MS) : undefined;
    return () => clearInterval(interval);
  }, [isWaiting]);

  if (isOver(offered, isLatest) && addedId === null) {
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
      {offer ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {offer.type === "added" ? (
            <ServiceIcon id={offer.server.catalogId} name={offer.server.name} />
          ) : offer.type === "available" ? (
            <ServiceIcon id={offer.entry.id} name={offer.entry.name} />
          ) : null}
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              accessibilityRole="header"
              style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}
            >
              {getTitle(offer)}
            </Text>
            {offer.type === "custom" ? null : <BodyText isMuted>{getText(offer)}</BodyText>}
          </View>
        </View>
      ) : error ? null : (
        <BodyText isMuted>Loading…</BodyText>
      )}
      <ErrorAlert
        title={servers ? "Could not refresh the connections" : "Could not load the connections"}
        error={error}
      />
      {offer?.type === "available" ? (
        <McpSignIn
          name={offer.entry.name}
          catalogId={offer.entry.id}
          label="Connect"
          write={connectMcpServer({ catalogId: offer.entry.id })}
        />
      ) : offer?.type === "custom" ? (
        <McpConnectForm onConnected={({ id }) => setAddedId(id)} />
      ) : offer?.type === "added" && !connected ? (
        <>
          <ErrorAlert title="Clanki cannot use this service now" error={offer.server.lastError} />
          <McpSignIn
            name={offer.server.name}
            catalogId={offer.server.catalogId}
            label="Sign in again"
            write={signInAgain(offer.server.id)}
          />
        </>
      ) : null}
      {connected ? <McpAccess server={connected} /> : null}
      {connected && isLatest && !isAnswering ? (
        <Button
          label="Continue"
          isPrimary
          isSmall
          isDisabled={send.isPending}
          onPress={() => send.run({ chatId, message: getContinueMessage(connected) })}
        />
      ) : null}
      <ErrorAlert title="Could not send the message" error={send.error} />
    </View>
  );
}

function getTitle(offer: ServerOffer): string {
  switch (offer.type) {
    case "added":
      return offer.server.name;
    case "available":
      return offer.entry.name;
    default:
      return "Custom MCP server";
  }
}

function getText(offer: Exclude<ServerOffer, { type: "custom" }>): string {
  switch (offer.type) {
    case "added":
      return offer.server.status === "connected" ? "Connected" : offer.server.host;
    case "available":
      return offer.entry.description;
    default:
      return "This service is not connected any more.";
  }
}
