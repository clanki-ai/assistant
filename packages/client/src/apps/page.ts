import { APP_PAGE_POLICY } from "@clanki/contracts/apps/frame";

/**
 * Runs inside the page of an app, before its own scripts. Every message is one text of JSON, which is
 * all that the web view of a phone can send.
 */
const BINDING = `(() => {
  const phone = window.ReactNativeWebView;
  const send = (message) => {
    const text = JSON.stringify(message);
    if (phone) phone.postMessage(text);
    else parent.postMessage(text, "*");
  };
  const calls = new Map();
  addEventListener("message", ({ source, data }) => {
    if (!phone && source !== parent) return;
    const { id, type, value, message } = JSON.parse(data);
    const call = calls.get(id);
    if (!call) return;
    if (type === "result") call.onRows(value);
    else call.onError(new Error(message));
  });
  const call = (method, sql, params, onRows, onError) => {
    // Not a count, or a page that loads again could get an answer for the one before it.
    const id = String(Math.random());
    send({ type: "call", id, method, params: { sql, params } });
    calls.set(id, { onRows, onError });
    return id;
  };
  const sql = (query, params) =>
    new Promise((resolve, reject) => {
      const end = (then) => (value) => {
        calls.delete(id);
        then(value);
      };
      const id = call("sql", query, params, end(resolve), end(reject));
    });
  // Of the live queries for which the page does not show it itself.
  const failures = new Map();
  const alert = document.createElement("div");
  alert.setAttribute("role", "alert");
  alert.style = "position:sticky;bottom:0;padding:12px 16px;background:#b91c1c;color:#fff;font:14px system-ui";
  const showFailures = () => {
    if (failures.size === 0) return alert.remove();
    const messages = [...new Set(failures.values())].join(" ");
    alert.textContent = "Could not load the data of this app. " + messages;
    document.documentElement.append(alert);
  };
  const live = (query, params, onRows, onError) => {
    if (typeof params === "function") return live(query, [], params, onRows);
    const forget = () => {
      if (failures.delete(id)) showFailures();
    };
    const showRows = (rows) => {
      forget();
      onRows(rows);
    };
    const showError = (error) => {
      failures.set(id, error.message);
      showFailures();
    };
    const id = call("live", query, params, showRows, onError ?? showError);
    return () => {
      calls.delete(id);
      forget();
      send({ type: "stop", id });
    };
  };
  window.clanki = Object.freeze({ sql, live });
  send({ type: "start" });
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
