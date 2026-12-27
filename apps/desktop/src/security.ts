import type { App, InputEvent, Session, WebPreferences } from "electron";

import {
  isAllowedRequest,
  isAppUrl,
  toExternalUrl,
  withContentSecurityPolicy,
} from "./content-policy.ts";
import { log } from "@clanki/contracts/log";

/**
 * Every security setting of the window is in this file, and the rules for addresses are in
 * `content-policy.ts`. There is no preload script and no IPC, so the page has only what a website
 * has. Most preferences repeat Electron's defaults, so that a change to them stands out.
 */
export const webPreferences: WebPreferences = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  experimentalFeatures: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  // Elsewhere, Electron downloads dictionaries from Google for this.
  spellcheck: process.platform === "darwin",
};

/** Nothing listens here, and only an administrator could change that. */
const DEAD_PROXY = "http://127.0.0.1:1";
/** How long after a click a link may leave the app. */
const CLICK_LIFETIME_MS = 1_000;

/** Lets the page look up no names, which would tell a DNS server. Call it before the app is ready. */
export function blockNameLookups(app: App): void {
  // The server and the user's browser are other processes, which this does not affect.
  app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND , EXCLUDE 127.0.0.1");
}

/** Limits what pages can load and ask for. Await it before the first page is loaded. */
export async function secureSession(session: Session, appOrigin: string): Promise<void> {
  // `webRequest` does not see everything, such as WebRTC over TCP. This leads all of it nowhere.
  // `<-loopback>` removes the exception that Chromium makes for this machine.
  await session.setProxy({
    proxyRules: DEAD_PROXY,
    proxyBypassRules: `<-loopback>;${new URL(appOrigin).host}`,
  });
  session.webRequest.onBeforeRequest(({ url }, callback) => {
    callback({ cancel: !isAllowedRequest(url, appOrigin) });
  });
  session.webRequest.onHeadersReceived(({ responseHeaders }, callback) => {
    callback({ responseHeaders: withContentSecurityPolicy(responseHeaders) });
  });

  // Camera, microphone, location, notifications, clipboard, USB, screen capture and so on.
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.on("will-download", (event) => event.preventDefault());
}

/** Holding a key down does not count again. Electron passes these details, although its types leave them out. */
function canOpenLink(input: InputEvent): boolean {
  switch (input.type) {
    case "mouseUp":
      return !("button" in input && input.button === "right");
    case "keyDown":
    case "rawKeyDown":
      return (
        "key" in input &&
        input.key === "Enter" &&
        "isAutoRepeat" in input &&
        input.isAutoRepeat === false
      );
    default:
      return input.type === "gestureTap";
  }
}

/**
 * Keeps every page on the app's address. Other links go to `openExternal`, in no new window. Each
 * click or press of Enter opens at most one, so a script alone cannot send data out in one.
 */
export function secureNavigation(
  app: App,
  appOrigin: string,
  openExternal: (url: string) => void,
): void {
  const stayInApp = (event: { url: string; preventDefault: () => void }) => {
    if (!isAppUrl(event.url, appOrigin)) {
      event.preventDefault();
      log.warn(`Blocked navigation to ${event.url}`);
    }
  };

  app.on("web-contents-created", (_created, contents) => {
    contents.on("will-frame-navigate", stayInApp);
    contents.on("will-redirect", stayInApp);
    contents.on("will-attach-webview", (event) => event.preventDefault());

    // No UDP. TCP goes to the proxy above.
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");

    // Only real input causes these events. The page cannot fake them.
    let clickedAt = -Infinity;
    contents.on("input-event", (_event, input) => {
      if (canOpenLink(input)) {
        clickedAt = performance.now();
      }
    });

    contents.setWindowOpenHandler(({ url }) => {
      const externalUrl = toExternalUrl(url, appOrigin);
      if (externalUrl && performance.now() - clickedAt < CLICK_LIFETIME_MS) {
        clickedAt = -Infinity;
        openExternal(externalUrl);
      } else {
        log.warn(`Blocked opening ${url}`);
      }
      return { action: "deny" };
    });
  });
}

/**
 * Ends all requests of the window. Once the server has stopped, another program can take its port
 * and would receive the session with every request.
 */
export function cutOff(session: Session): void {
  session.webRequest.onBeforeRequest((_request, callback) => callback({ cancel: true }));
}
