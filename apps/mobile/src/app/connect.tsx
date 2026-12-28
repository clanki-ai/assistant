import { useEffect, useEffectEvent, useState } from "react";
import { Alert, Keyboard, TextInput, View } from "react-native";

import { openSession } from "@clanki/client/data/session";
import { getSpace } from "@clanki/client/platform";
import {
  type PairingLink,
  type PairingLinkProblem,
  parsePairingLink,
} from "@clanki/client/pairing-link";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { CodeScanner } from "#/components/code-scanner.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { listenForLinks } from "#/lib/opened-link.ts";
import { getNotice } from "#/lib/session.ts";
import { useColors } from "#/lib/theme.ts";

const LINK_ERRORS: Record<PairingLinkProblem, string> = {
  "not-a-link":
    "This is not a link that connects a phone. Get one in the desktop app, under Settings, Account, or ask the person who invited you.",
  "not-secure": "This link is not secure. Clanki only connects to an address with https://.",
};

const ask = (title: string, message: string, yes: string) =>
  new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: yes, onPress: () => resolve(true) },
    ]);
  });

/** Whoever makes a code chooses the server, and that server then sees everything the user does. */
function confirmServer({ server }: PairingLink): Promise<boolean> {
  const space = getSpace(server);
  if (space !== null) {
    return ask(
      `Open “${space}”?`,
      "Someone shares this with you from their own computer. You will see the apps and data that they put in it, and cannot change anything. Only open it if you know who sent you the link.",
      "Yes, open",
    );
  }
  const message =
    server.type === "token"
      ? new URL(server.origin).host
      : "A computer that is reached with Connect. Only connect with a code or link that you just made on your own computer.";
  return ask("Connect to this computer?", message, "Yes, connect");
}

const openLink = ({ server, token }: PairingLink) =>
  openSession({ link: token, app: "iPhone" }, server);

export default function ConnectScreen() {
  const colors = useColors();
  const [notice, setNotice] = useState(getNotice);
  const wasGuest = getNotice()?.isForGuest === true;
  const [text, setText] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const pairing = useMutation(openLink);

  const connect = async (scannedOrPasted: string) => {
    // The keyboard can cover the error.
    Keyboard.dismiss();
    setNotice(null);
    pairing.reset();
    const link = parsePairingLink(scannedOrPasted, __DEV__);
    if (typeof link === "string") {
      setLinkError(LINK_ERRORS[link]);
      return;
    }
    setLinkError(null);
    if (await confirmServer(link)) {
      pairing.run(link);
    }
  };

  const onOpenedLink = useEffectEvent((link: string) => void connect(link));
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- a link comes from outside of the app
  useEffect(() => listenForLinks(onOpenedLink), []);

  return (
    <Page>
      <ErrorAlert title={notice?.title ?? ""} error={notice?.error} />
      {wasGuest ? (
        <BodyText>Do you have a new link? Open it on this phone, or scan its code.</BodyText>
      ) : (
        <>
          <BodyText>
            On your computer, open Settings in Clanki and choose “Connect a phone”.
          </BodyText>
          <BodyText isMuted>
            Did someone invite you to see what they share? Open their link on this phone, or scan
            its code.
          </BodyText>
        </>
      )}
      <CodeScanner onScan={(code) => void connect(code)} />
      <View style={{ gap: 12 }}>
        <BodyText isMuted>Or paste a link</BodyText>
        <TextInput
          accessibilityLabel="Pairing link"
          placeholder="Link"
          placeholderTextColor={colors.mutedText}
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          textContentType="none"
          returnKeyType="go"
          onSubmitEditing={() => void connect(text)}
          style={{
            minHeight: 50,
            paddingHorizontal: 16,
            fontSize: 17,
            borderRadius: 14,
            borderCurve: "continuous",
            backgroundColor: colors.card,
            color: colors.text,
          }}
        />
        <Button
          label={pairing.isPending ? "Connecting…" : "Connect"}
          isDisabled={pairing.isPending || text.trim() === ""}
          onPress={() => void connect(text)}
        />
      </View>
      <ErrorAlert title="Could not connect" error={linkError ?? pairing.error} />
    </Page>
  );
}
