import { useNavigation } from "expo-router";
import { useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

import { composePhonePage, PAINTED } from "@clanki/client/apps/phone-page";
import { serveApp } from "@clanki/client/data/apps";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { client } from "#/lib/client.ts";

/** The policy of the page does not stop WebRTC, which sends to any address. */
const WITHOUT_WEBRTC = `
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;
  delete window.RTCDataChannel;
`;

/** The addresses of what is given as text: the page of the web view, and that of the app inside it. */
const OWN_PAGES = new Set(["about:blank", "about:srcdoc"]);

export function AppView({ source }: { source: string }) {
  const [hasStopped, setHasStopped] = useState(false);
  if (hasStopped) {
    return (
      <Page>
        <ErrorAlert
          title="The app stopped"
          error="iOS ended it, which can happen when it needs memory."
          action={<Button label="Open again" onPress={() => setHasStopped(false)} />}
        />
      </Page>
    );
  }
  return <AppPage source={source} onStop={() => setHasStopped(true)} />;
}

/**
 * Shows the page of an app, which is not trusted. It gets an origin of its own, and can leave for no
 * other address, so a link does nothing.
 */
function AppPage({ source, onStop }: { source: string; onStop: () => void }) {
  const navigation = useNavigation();
  const webView = useRef<WebView<object>>(null);
  const receiver = useRef<((message: string) => void) | null>(null);
  const [isPainted, setIsPainted] = useState(false);

  // Before the page can send its first message.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- answers the page while it is open
  useLayoutEffect(() => {
    const isOnScreen = () => navigation.isFocused() && AppState.currentState !== "background";
    return client.start(
      serveApp({
        source,
        listen: (receive) => {
          receiver.current = receive;
          return () => {
            receiver.current = null;
          };
        },
        send: (message) => webView.current?.postMessage(message),
        // The screen stays open below another tab, and in the background.
        whileVisible: (start) => {
          let stop: (() => void) | null = null;
          const follow = () => {
            if (isOnScreen()) {
              stop ??= start();
            } else {
              stop?.();
              stop = null;
            }
          };
          follow();
          const state = AppState.addEventListener("change", follow);
          const leaveFocus = navigation.addListener("focus", follow);
          const leaveBlur = navigation.addListener("blur", follow);
          return () => {
            state.remove();
            leaveFocus();
            leaveBlur();
            stop?.();
          };
        },
      }),
      () => undefined,
    );
  }, [source, navigation]);

  return (
    <View style={{ flex: 1 }}>
      <WebView<object>
        ref={webView}
        source={{ html: composePhonePage(source) }}
        onMessage={({ nativeEvent: { data } }) => {
          if (data === PAINTED) {
            setIsPainted(true);
          } else {
            receiver.current?.(data);
          }
        }}
        injectedJavaScriptBeforeContentLoaded={WITHOUT_WEBRTC}
        // Or the page still has it, which is in a frame itself.
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
        // By default, it asks iOS to open what is not a web address, such as a mail, in another app.
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={({ url }) => OWN_PAGES.has(url)}
        // Or holding a link loads its address.
        allowsLinkPreview={false}
        incognito
        onContentProcessDidTerminate={onStop}
        // The page reaches the edges of the screen, and keeps the app away from them itself.
        contentInsetAdjustmentBehavior="never"
        style={{ backgroundColor: "transparent" }}
      />
      {/* The web view is empty while WebKit starts, which can take seconds. */}
      {isPainted ? null : (
        <View style={StyleSheet.absoluteFill}>
          <Page>
            <ActivityIndicator accessibilityLabel="Loading" />
          </Page>
        </View>
      )}
    </View>
  );
}
