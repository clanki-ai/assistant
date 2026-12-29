import { type ReactNode, useRef, useState } from "react";
import { View } from "react-native";
import { Portal, PortalProvider } from "react-native-teleport";
import { WebView } from "react-native-webview";

import { composePhonePage, PAINTED } from "@clanki/client/apps/phone-page";
import { type AppWebView, AppWebViewContext, type ShownApp } from "#/lib/app-web-view.ts";

/** The policy of the page does not stop WebRTC, which sends to any address. */
const WITHOUT_WEBRTC = `
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;
  delete window.RTCDataChannel;
`;

/** The addresses of what is given as text: the page of the web view, and that of the app inside it. */
const OWN_PAGES = new Set(["about:blank", "about:srcdoc"]);

/** What the web view holds while no screen shows an app. */
const NO_APP = "<!doctype html>";

/**
 * Keeps one web view running for the pages of all apps, because iOS takes most of a second to start
 * one. It moves into the screen that shows an app, and waits out of sight in between.
 *
 * A page is not trusted. It gets an origin of its own, and can leave for no other address, so a link
 * does nothing.
 */
export function AppWebViewProvider({ children }: { children: ReactNode }) {
  const webView = useRef<WebView<object>>(null);
  const [apps, setApps] = useState<readonly ShownApp[]>([]);
  // A web view whose page iOS ended does not load another one.
  const [restarts, setRestarts] = useState(0);
  const app = apps.at(-1);

  const context: AppWebView = {
    show: (shown) => {
      setApps((current) => [...current, shown]);
      return () => setApps((current) => current.filter((other) => other !== shown));
    },
    send: (message) => webView.current?.postMessage(message),
  };

  return (
    <PortalProvider>
      <AppWebViewContext value={context}>{children}</AppWebViewContext>
      <View
        style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
        pointerEvents="none"
        accessibilityElementsHidden
      >
        <Portal {...(app ? { hostName: app.place } : {})} style={{ flex: 1 }}>
          <View style={{ flex: 1 }}>
            <WebView<object>
              key={restarts}
              ref={webView}
              source={{
                // The key makes it another page, also for an app that is already loaded.
                html: app ? composePhonePage(app.source, app.key) : NO_APP,
              }}
              onMessage={({ nativeEvent: { data } }) => {
                // The page before this one can still send something.
                if (!app || !data.startsWith(app.key)) {
                  return;
                }
                const message = data.slice(app.key.length);
                if (message === PAINTED) {
                  app.onPainted();
                } else {
                  app.onMessage(message);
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
              onContentProcessDidTerminate={() => {
                setRestarts((count) => count + 1);
                app?.onStop();
              }}
              // The page reaches the edges of the screen, and keeps the app away from them itself.
              contentInsetAdjustmentBehavior="never"
              style={{ backgroundColor: "transparent" }}
            />
          </View>
        </Portal>
      </View>
    </PortalProvider>
  );
}
