import { useEffect, useEffectEvent, useState } from "react";
import { Alert, Keyboard, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";

import { openSession } from "@clanki/client/data/session";
import { getSpace } from "@clanki/client/platform";
import {
  type PairingLink,
  type PairingLinkProblem,
  parsePairingLink,
  WHERE_TO_GET_A_LINK,
} from "@clanki/client/pairing-link";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { ClankiMark } from "#/components/clanki-mark.tsx";
import { Button } from "#/components/button.tsx";
import { CodeScanner } from "#/components/code-scanner.tsx";
import { HeadlineText } from "#/components/headline-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { TextField } from "#/components/text-field.tsx";
import { listenForLinks } from "#/lib/opened-link.ts";
import { getNotice } from "#/lib/session.ts";

/** In step with the keyboard. */
const MOVE = LinearTransition.duration(200);
const APPEAR = FadeIn.duration(200).reduceMotion(ReduceMotion.Never);
/** At once with Reduce Motion, because the title is then already in its place. */
const VANISH = FadeOut.duration(200);

const LINK_ERRORS: Record<PairingLinkProblem, string> = {
  "not-a-link": "This is not a link that connects a phone.",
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
      : "It is reached with Connect. Only connect with a code or link that you just made yourself.";
  return ask("Connect to this Clanki?", message, "Yes, connect");
}

const openLink = ({ server, token }: PairingLink) =>
  openSession({ link: token, app: "iPhone" }, server);

export default function ConnectScreen() {
  const [notice, setNotice] = useState(getNotice);
  const wasGuest = getNotice()?.isForGuest === true;
  const [text, setText] = useState("");
  const hasLink = text.trim() !== "";
  const [isTyping, setIsTyping] = useState(false);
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
    <Page hasTextField keepsOffset={!wasGuest}>
      <ErrorAlert title={notice?.title ?? ""} error={notice?.error} />
      {wasGuest ? (
        <BodyText>Do you have a new link? Open it on this phone, or scan its code.</BodyText>
      ) : (
        <LayoutAnimationConfig skipEntering>
          <View style={{ alignItems: "center", gap: 16, paddingVertical: 12 }}>
            {/* The keyboard would push it behind the clock. */}
            {isTyping ? null : (
              <Animated.View entering={APPEAR} exiting={VANISH}>
                <ClankiMark size={64} />
              </Animated.View>
            )}
            <Animated.View layout={MOVE} style={{ alignSelf: "stretch", gap: 8 }}>
              <HeadlineText>Connect to your Clanki</HeadlineText>
              {isTyping ? null : (
                <Animated.View entering={APPEAR} exiting={VANISH}>
                  <BodyText isCentered isMuted>
                    {WHERE_TO_GET_A_LINK}
                  </BodyText>
                </Animated.View>
              )}
            </Animated.View>
          </View>
        </LayoutAnimationConfig>
      )}
      <Animated.View layout={MOVE}>
        <CodeScanner isPrimary={!hasLink} onScan={(code) => void connect(code)} />
      </Animated.View>
      <Animated.View layout={MOVE} style={{ gap: 12 }}>
        <TextField
          accessibilityLabel="Pairing link"
          placeholder="Or paste a link"
          value={text}
          onChangeText={setText}
          onFocus={() => setIsTyping(true)}
          onBlur={() => setIsTyping(false)}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => void connect(text)}
        />
        {hasLink ? (
          <Button
            label={pairing.isPending ? "Connecting…" : "Connect"}
            isPrimary
            isDisabled={pairing.isPending}
            onPress={() => void connect(text)}
          />
        ) : null}
      </Animated.View>
      <ErrorAlert title="Could not connect" error={linkError ?? pairing.error} />
      {wasGuest ? null : (
        <Animated.View layout={MOVE}>
          <BodyText isCentered isMuted>
            Did someone invite you to see what they share? Open their link on this phone, or scan
            its code.
          </BodyText>
        </Animated.View>
      )}
    </Page>
  );
}
