import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Keyboard, TextInput, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { CodeScanner } from "#/components/code-scanner.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { type PairingLink, parsePairingLink } from "#/lib/pairing-link.ts";
import { connect } from "#/lib/session.ts";
import { useColors } from "#/lib/theme.ts";
import { useSession } from "#/lib/use-session.ts";

/** Whoever makes a code chooses the server, and that server then sees everything the user does. */
function confirmServer({ origin }: PairingLink): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert("Connect to this server?", new URL(origin).host, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Connect", onPress: () => resolve(true) },
    ]);
  });
}

export default function ConnectScreen() {
  const { notice, open } = useSession();
  const colors = useColors();
  const [text, setText] = useState("");
  const pairing = useMutation({
    mutationFn: async (link: string) => {
      // Else it can cover what went wrong.
      Keyboard.dismiss();
      const parsed = parsePairingLink(link);
      return (await confirmServer(parsed)) ? connect(parsed) : null;
    },
    onSuccess: (session) => {
      if (session) {
        open(session);
      }
    },
  });

  return (
    <Page>
      {pairing.isIdle ? <ErrorAlert title={notice?.title ?? ""} error={notice?.error} /> : null}
      <BodyText>
        On your computer, open Settings in Clanki and choose “Connect a phone”. Tailscale has to be
        connected on this phone.
      </BodyText>
      <CodeScanner onScan={(code) => pairing.mutate(code)} />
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
          onSubmitEditing={() => pairing.mutate(text)}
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
          onPress={() => pairing.mutate(text)}
        />
      </View>
      <ErrorAlert title="Could not connect" error={pairing.error} />
    </Page>
  );
}
