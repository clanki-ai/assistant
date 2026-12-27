import { useEffect, useEffectEvent, useState } from "react";
import { Text, View } from "react-native";

import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery, refreshMcpServers } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getContinueMessage, getServerOffer, type ServerOffer } from "@clanki/client/server-offer";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { canSignInHere, connectMcpServer, signInAgain } from "#/lib/mcp-sign-in.ts";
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
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- nothing tells the phone when the user connects it on the computer instead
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
        title={
          servers
            ? "Could not refresh the connected services"
            : "Could not load the connected services"
        }
        error={error}
      />
      {offer?.type === "available" ? (
        <SignIn name={offer.entry.name} label="Connect" write={connectMcpServer(offer.entry.id)} />
      ) : offer?.type === "added" && !connected ? (
        <>
          <ErrorAlert title="Clanki cannot use this service now" error={offer.server.lastError} />
          <SignIn
            name={offer.server.name}
            label="Sign in again"
            write={signInAgain(offer.server.id)}
          />
        </>
      ) : null}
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

type SignInProps = {
  name: string;
  label: string;
  write: ReturnType<typeof connectMcpServer>;
};

/** The list of servers tells the card when it is done. */
function SignIn({ name, label, write }: SignInProps) {
  const signIn = useMutation(write);
  const [hasStopped, setHasStopped] = useState(false);
  if (!canSignInHere) {
    return (
      <BodyText isMuted>
        {`To connect ${name} on this phone, update it to iOS 17.4 or later. Or ${ON_COMPUTER}`}
      </BodyText>
    );
  }
  return (
    <>
      <ErrorAlert title={`Could not connect ${name}`} error={signIn.error} />
      {hasStopped ? (
        <BodyText isMuted>
          {`${name} is not connected, because the sign-in did not finish. Try again, or ${ON_COMPUTER}`}
        </BodyText>
      ) : null}
      <Button
        label={signIn.isPending ? "Connecting…" : label}
        isPrimary
        isSmall
        isDisabled={signIn.isPending}
        onPress={() => {
          setHasStopped(false);
          signIn.run(undefined, { onSuccess: (isConnected) => setHasStopped(!isConnected) });
        }}
      />
    </>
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

const ON_COMPUTER = "open the Clanki app on the computer that it runs on.";

function getText(offer: ServerOffer): string {
  switch (offer.type) {
    case "added":
      return offer.server.status === "connected" ? "Connected" : offer.server.host;
    case "available":
      return offer.entry.description;
    case "custom":
      return `To connect an MCP server of your own, ${ON_COMPUTER}`;
    default:
      return "This service is not connected any more.";
  }
}
