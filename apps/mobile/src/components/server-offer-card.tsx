import { useEffect, useEffectEvent } from "react";
import { Text, View } from "react-native";

import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery, refreshMcpServers } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getContinueMessage, getServerOffer, type ServerOffer } from "@clanki/client/server-offer";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const REFRESH_MS = 5_000;

type ServerOfferCardProps = {
  chatId: string;
  offered: string;
  /** Whether nothing came after the answer with this card. */
  isLatest: boolean;
};

/** The sign-in returns to the computer that Clanki runs on, so the phone only follows it. */
export function ServerOfferCard({ chatId, offered, isLatest }: ServerOfferCardProps) {
  const colors = useColors();
  const { data: servers, error } = useScreenQuery(mcpServersQuery());
  const send = useMutation(sendMessage);
  const offer = servers && getServerOffer(offered, servers);
  const connected =
    offer?.type === "added" && offer.server.status === "connected" ? offer.server : null;

  const refresh = useMutation(refreshMcpServers);
  const refreshNow = useEffectEvent(() => refresh.run());
  const isWaiting = useIsOnScreen() && isLatest && connected === null;
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- nothing tells the phone that the user connected it on the computer
  useEffect(() => {
    const interval = isWaiting ? setInterval(refreshNow, REFRESH_MS) : undefined;
    return () => clearInterval(interval);
  }, [isWaiting]);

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
        <View style={{ gap: 4 }}>
          <Text
            accessibilityRole="header"
            style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}
          >
            {getTitle(offer)}
          </Text>
          <BodyText isMuted>{getText(offer)}</BodyText>
        </View>
      ) : error ? null : (
        <BodyText isMuted>Loading…</BodyText>
      )}
      <ErrorAlert
        title={servers ? "Could not refresh the servers" : "Could not load the servers"}
        error={error}
      />
      {connected && isLatest ? (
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
      return "Custom server";
  }
}

const ON_COMPUTER = "open the Clanki app on the computer that it runs on.";

function getText(offer: ServerOffer): string {
  switch (offer.type) {
    case "added":
      return offer.server.status === "connected" ? "Connected" : `To sign in again, ${ON_COMPUTER}`;
    case "available":
      return `${offer.entry.description}. To connect it, ${ON_COMPUTER}`;
    case "custom":
      return `To connect a server of your own, ${ON_COMPUTER}`;
    default:
      return "This server is not connected any more.";
  }
}
