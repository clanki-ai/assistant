import type { App, InputEvent, Session, WebContents, WebPreferences } from "electron";

import {
  isAllowedRequest,
  isAppUrl,
  toExternalUrl,
  withContentSecurityPolicy,
} from "./content-policy.ts";
import { log } from "@clanki/contracts/log";

/** There is no preload script and no IPC. Most of these repeat Electron's defaults, so that a change stands out. */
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
  // Elsewhere, Electron downloads dictionaries from Google.
  spellcheck: process.platform === "darwin",
};

/** Only an administrator can listen on this port. */
const DEAD_PROXY = "http://127.0.0.1:1";
const CLICK_LIFETIME_MS = 1_000;

/** Where the app finds and downloads its updates. A release leads on to the second. */
const UPDATE_HOSTS = ["github.com", "*.githubusercontent.com"];

/**
 * Call it before the app is ready. A lookup would tell a DNS server what a page asks for. The names
 * of the updates tell nothing, and the pages still cannot reach them: `secureSession()` sees to that.
 */
export function blockNameLookups(app: App): void {
  const allowed = ["127.0.0.1", ...UPDATE_HOSTS].map((host) => `EXCLUDE ${host}`);
  app.commandLine.appendSwitch("host-resolver-rules", ["MAP * ~NOTFOUND", ...allowed].join(", "));
}

/** Await it before the first page loads. */
export async function secureSession(session: Session, appOrigin: string): Promise<void> {
  // `webRequest` does not see everything, such as WebRTC over TCP.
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

  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.on("will-download", (event) => event.preventDefault());
}

/** Electron passes these details, although its types leave them out. */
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

export function secureNavigation(
  app: App,
  getAppOrigin: (contents: WebContents) => string,
  openExternal: (url: string) => void,
): void {
  app.on("web-contents-created", (_created, contents) => {
    const stayInApp = (event: { url: string; preventDefault: () => void }) => {
      if (!isAppUrl(event.url, getAppOrigin(contents))) {
        event.preventDefault();
        log.warn(`Blocked navigation to ${event.url}`);
      }
    };
    contents.on("will-frame-navigate", stayInApp);
    contents.on("will-redirect", stayInApp);
    contents.on("will-attach-webview", (event) => event.preventDefault());

    // TCP goes to the dead proxy.
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");

    // Only real input causes these events, and each opens at most one link, so a script cannot leak data in one.
    let clickedAt = -Infinity;
    contents.on("input-event", (_event, input) => {
      if (canOpenLink(input)) {
        clickedAt = performance.now();
      }
    });

    contents.setWindowOpenHandler(({ url }) => {
      const externalUrl = toExternalUrl(url, getAppOrigin(contents));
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

/** Once the server has stopped, another program can take its port and would receive the session. */
export function cutOff(session: Session): void {
  session.webRequest.onBeforeRequest((_request, callback) => callback({ cancel: true }));
}
