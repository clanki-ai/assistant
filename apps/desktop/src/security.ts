import type { App, Session, WebPreferences } from "electron";

import {
  isAllowedRequest,
  isAppUrl,
  toExternalUrl,
  withContentSecurityPolicy,
} from "./content-policy.ts";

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

/** Limits what pages can load and ask for. Call it before the first page is loaded. */
export function secureSession(session: Session, appOrigin: string): void {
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

/** Keeps every page on the app's address. Other links go to `openExternal`, in no new window. */
export function secureNavigation(
  app: App,
  appOrigin: string,
  openExternal: (url: string) => void,
): void {
  const stayInApp = (event: { url: string; preventDefault: () => void }) => {
    if (!isAppUrl(event.url, appOrigin)) {
      event.preventDefault();
      console.warn(`Blocked navigation to ${event.url}`);
    }
  };

  app.on("web-contents-created", (_created, contents) => {
    contents.on("will-frame-navigate", stayInApp);
    contents.on("will-redirect", stayInApp);
    contents.on("will-attach-webview", (event) => event.preventDefault());

    contents.setWindowOpenHandler(({ url }) => {
      const externalUrl = toExternalUrl(url, appOrigin);
      if (externalUrl) {
        openExternal(externalUrl);
      }
      return { action: "deny" };
    });
  });
}
