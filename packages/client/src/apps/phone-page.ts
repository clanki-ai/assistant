import { APP_PAGE_POLICY } from "@clanki/contracts/apps/frame";

import { composeAppPage } from "./page.ts";

/**
 * Runs inside the page of an app. Tells the page around it the background, which that shows between
 * the app and the edges of the screen.
 */
const REPORT_BACKGROUND = `<script>(() => {
  const report = () => {
    const [page, body] = [document.documentElement, document.body].map(
      (element) => getComputedStyle(element).backgroundColor,
    );
    parent.postMessage({ background: page === "rgba(0, 0, 0, 0)" ? body : page }, "*");
  };
  addEventListener("DOMContentLoaded", report);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", report);
})();</script>
`;

/** What the web view tells the phone app once the owner can see the page of the app. */
export const PAINTED = "painted";

/**
 * The answers of the phone app have no source.
 *
 * WebKit draws the second frame only after the first one, with the loaded app, is on the screen.
 */
const RELAY = `(() => {
  const app = document.querySelector("iframe").contentWindow;
  addEventListener("message", ({ source, data }) => {
    if (source === app) {
      if (typeof data === "string") window.ReactNativeWebView.postMessage(data);
      else document.documentElement.style.backgroundColor = data.background;
    } else if (source === null) app.postMessage(data, "*");
  });
  addEventListener("load", () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.ReactNativeWebView.postMessage("${PAINTED}"));
    });
  });
})();`;

/**
 * What the web view of the phone app shows: the page of an app in a frame. The sandbox also keeps that
 * page out of the frames it makes itself, where iOS does not always run what the phone app injects.
 */
export function composePhonePage(source: string): string {
  const page = composeAppPage(REPORT_BACKGROUND + source)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;");
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${APP_PAGE_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
  :root { color-scheme: light dark; }
  html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: 0; }
  body {
    box-sizing: border-box;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
</style>
<iframe sandbox="allow-scripts" srcdoc="${page}"></iframe>
<script>${RELAY}</script>`;
}
