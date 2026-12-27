import { APP_PAGE_POLICY } from "@clanki/contracts/apps/frame";

/**
 * Runs inside the page of an app, before its own scripts. Every message is one text of JSON, which is
 * all that the web view of a phone can send.
 */
const BINDING = `(() => {
  const phone = window.ReactNativeWebView;
  const waiting = new Map();
  addEventListener("message", ({ source, data }) => {
    if (!phone && source !== parent) return;
    const answer = JSON.parse(data);
    const call = waiting.get(answer.id);
    if (!call) return;
    waiting.delete(answer.id);
    if (answer.type === "result") call.resolve(answer.value);
    else call.reject(new Error(answer.message));
  });
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      // Not a count, or a page that loads again could get an answer for the one before it.
      const id = String(Math.random());
      const message = JSON.stringify({ type: "call", id, method, params });
      waiting.set(id, { resolve, reject });
      if (phone) phone.postMessage(message);
      else parent.postMessage(message, "*");
    });
  window.clanki = Object.freeze({
    query: (entity, options) => call("query", { entity, options }),
  });
})();`;

const STYLE = ":root { color-scheme: light dark; font-family: system-ui, sans-serif; }";

/**
 * The complete page of an app. What comes before the source also holds when that has a `<html>` and
 * `<head>` of its own, which the browser then merges. On the phone the policy is only here.
 */
export function composeAppPage(source: string): string {
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${APP_PAGE_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${STYLE}</style>
<script>${BINDING}</script>
${source}`;
}
