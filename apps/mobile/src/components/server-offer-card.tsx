import { openBrowserAsync } from "expo-web-browser";
import { useEffect, useEffectEvent, useState } from "react";
import { Text, View } from "react-native";

import { sendMessage } from "@clanki/client/data/chats";
import {
  cancelMcpSignIn,
  mcpServersQuery,
  refreshMcpServers,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import {
  getAccessUrl,
  getContinueMessage,
  getServerOffer,
  type ServerOffer,
} from "@clanki/client/server-offer";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import {
  canSignInHere,
  connectMcpServer,
  type SignInCode,
  signInAgain,
} from "#/lib/mcp-sign-in.ts";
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
  const accessUrl = connected && getAccessUrl(connected);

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
        <SignIn
          name={offer.entry.name}
          catalogId={offer.entry.id}
          label="Connect"
          write={connectMcpServer(offer.entry.id)}
        />
      ) : offer?.type === "added" && !connected ? (
        <>
          <ErrorAlert title="Clanki cannot use this service now" error={offer.server.lastError} />
          <SignIn
            name={offer.server.name}
            catalogId={offer.server.catalogId}
            label="Sign in again"
            write={signInAgain(offer.server.id)}
          />
        </>
      ) : null}
      {connected && accessUrl !== null ? (
        <>
          <BodyText isMuted>
            Clanki sees only what is public, until you choose what else it can read.
          </BodyText>
          <OpenPage label={`Choose on ${connected.name}`} url={accessUrl} />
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
  catalogId: string | null;
  label: string;
  write: ReturnType<typeof connectMcpServer>;
};

/** The list of servers tells the card when it is done. */
function SignIn({ name, catalogId, label, write }: SignInProps) {
  const signIn = useMutation(write);
  const cancel = useMutation(cancelMcpSignIn);
  const [code, setCode] = useState<SignInCode | null>(null);
  const [hasStopped, setHasStopped] = useState(false);
  if (!canSignInHere(catalogId)) {
    return (
      <BodyText isMuted>
        {`To connect ${name} on this phone, update it to iOS 17.4 or later. Or ${ON_COMPUTER}`}
      </BodyText>
    );
  }
  if (code) {
    return (
      <CodeSteps
        code={code}
        onCancel={() => {
          signIn.cancel();
          cancel.run();
        }}
      />
    );
  }
  return (
    <>
      <ErrorAlert title="Could not cancel the sign-in" error={cancel.error} />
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
          signIn.run(setCode, { onSuccess: (isConnected) => setHasStopped(!isConnected) });
        }}
      />
    </>
  );
}

function CodeSteps({ code: { code, url }, onCancel }: { code: SignInCode; onCancel: () => void }) {
  const colors = useColors();
  return (
    <>
      <BodyText>1. Copy this code. Touch and hold it to do that.</BodyText>
      <Text
        selectable
        style={{ color: colors.text, fontSize: 26, fontWeight: "600", letterSpacing: 3 }}
      >
        {code}
      </Text>
      <BodyText>2. Open the sign-in page, enter the code, and allow Clanki.</BodyText>
      <OpenPage label="Open sign-in page" url={url} isPrimary />
      <BodyText>3. Come back here. This card notices when you are done.</BodyText>
      <BodyText isMuted>
        Never enter a code that someone else sent you. It would give them your access.
      </BodyText>
      <Button label="Cancel" isSmall onPress={onCancel} />
    </>
  );
}

function OpenPage({
  label,
  url,
  isPrimary = false,
}: {
  label: string;
  url: string;
  isPrimary?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ErrorAlert title="Could not open the page" error={error} />
      <Button
        label={label}
        isPrimary={isPrimary}
        isSmall
        onPress={() => {
          setError(null);
          openBrowserAsync(url).catch(() => setError(`Open ${url} in your browser.`));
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
