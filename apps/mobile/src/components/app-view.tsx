import { randomUUID } from "expo-crypto";
import { useNavigation } from "expo-router";
import { use, useId, useLayoutEffect, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { PortalHost } from "react-native-teleport";

import { serveApp } from "@clanki/client/data/apps";
import { useClient } from "@clanki/client/react";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { AppWebViewContext } from "#/lib/app-web-view.ts";

export function AppView({ slug, source }: { slug: string; source: string }) {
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
  return <AppPage slug={slug} source={source} onStop={() => setHasStopped(true)} />;
}

/** Shows the page of an app in the web view that all apps share. */
function AppPage({ slug, source, onStop }: { slug: string; source: string; onStop: () => void }) {
  const client = useClient();
  const navigation = useNavigation();
  const { show, send } = use(AppWebViewContext);
  const place = useId();
  const [isPainted, setIsPainted] = useState(false);

  // Before the page can send its first message.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- answers the page while it is open
  useLayoutEffect(() => {
    const isOnScreen = () => navigation.isFocused() && AppState.currentState !== "background";
    const key = randomUUID();
    let receive: (message: string) => void = () => undefined;
    const stopServing = client.start(
      serveApp({
        slug,
        source,
        listen: (receiver) => {
          receive = receiver;
          return () => {
            receive = () => undefined;
          };
        },
        send: (message) => send(key + message),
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
    const hide = show({
      place,
      source,
      key,
      onMessage: (message) => receive(message),
      onPainted: () => setIsPainted(true),
      onStop,
    });
    return () => {
      hide();
      stopServing();
    };
  }, [client, slug, source, navigation, show, send, place, onStop]);

  return (
    <View style={{ flex: 1 }}>
      <PortalHost name={place} style={{ flex: 1 }} />
      {/* Until then, the web view still holds the page before this one. */}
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
