import { APP_PAGE_POLICY } from "@clanki/contracts/apps/frame";

import { composeAppPage } from "./page.ts";

/** The answers of the phone app have no source. */
const RELAY = `(() => {
  const app = document.querySelector("iframe").contentWindow;
  addEventListener("message", ({ source, data }) => {
    if (source === app) window.ReactNativeWebView.postMessage(data);
    else if (source === null) app.postMessage(data, "*");
  });
})();`;

/**
 * What the web view of the phone app shows: the page of an app in a frame. The sandbox also keeps that
 * page out of the frames it makes itself, where iOS does not always run what the phone app injects.
 */
export function composePhonePage(source: string): string {
  const page = composeAppPage(source).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${APP_PAGE_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; }
  html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: 0; }
</style>
<iframe sandbox="allow-scripts" srcdoc="${page}"></iframe>
<script>${RELAY}</script>`;
}
