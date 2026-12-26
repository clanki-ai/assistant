import { useState } from "react";
import { Alert, Keyboard, Platform, TextInput, View } from "react-native";

import { openSession } from "@clanki/client/data/session";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { CodeScanner } from "#/components/code-scanner.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { type PairingLink, parsePairingLink } from "#/lib/pairing-link.ts";
import { getNotice } from "#/lib/session.ts";
import { useColors } from "#/lib/theme.ts";

/** Whoever makes a code chooses the server, and that server then sees everything the user does. */
function confirmServer({ origin }: PairingLink): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert("Connect to this server?", new URL(origin).host, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Connect", onPress: () => resolve(true) },
    ]);
  });
}

const APP = Platform.OS === "ios" && Platform.isPad ? "iPad" : "iPhone";

const openLink = ({ origin, token }: PairingLink) =>
  openSession({ link: token, app: APP }, { type: "token", origin, token: null });

function readLink(text: string): PairingLink | Error {
  try {
    return parsePairingLink(text);
  } catch (error) {
    return error instanceof Error
      ? error
      : new Error("This link cannot be read.", { cause: error });
  }
}

export default function ConnectScreen() {
  const colors = useColors();
  const [notice, setNotice] = useState(getNotice);
  const [text, setText] = useState("");
  const [linkError, setLinkError] = useState<Error | null>(null);
  const pairing = useMutation(openLink);

  const connect = async (scannedOrPasted: string) => {
    // Else it can cover what went wrong.
    Keyboard.dismiss();
    setNotice(null);
    pairing.reset();
    const link = readLink(scannedOrPasted);
    if (link instanceof Error) {
      setLinkError(link);
      return;
    }
    setLinkError(null);
    if (await confirmServer(link)) {
      pairing.run(link);
    }
  };

  return (
    <Page>
      <ErrorAlert title={notice?.title ?? ""} error={notice?.error} />
      <BodyText>
        On your computer, open Settings in Clanki and choose “Connect a phone”. Tailscale has to be
        connected on this phone.
      </BodyText>
      <CodeScanner onScan={(code) => void connect(code)} />
      <View style={{ gap: 12 }}>
        <BodyText isMuted>Or paste a link</BodyText>
        <TextInput
          accessibilityLabel="Pairing link"
          placeholder="https://"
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
