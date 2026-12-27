/**
 * What the page of an app may load and run. Its author is not trusted, and it reads the data of the
 * owner. This stops ordinary requests, but not every way to send data out: issue #362 lists the ones
 * that are left.
 */
export const APP_PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
].join("; ");

export const APP_FRAME_PATH = "/app-frame";

/** Asks the page around it for the page of the app, and becomes that. */
const FRAME_HTML = `<!doctype html>
<meta charset="utf-8">
<title>App</title>
<script>
  addEventListener("message", ({ source, data }) => {
    if (source !== parent) return;
    const message = JSON.parse(data);
    if (message.type !== "document") return;
    document.open();
    document.write(message.html);
    document.close();
  });
  parent.postMessage(JSON.stringify({ type: "ready" }), "*");
</script>
`;

/**
 * The document in which the web app shows the page of an app. A frame made from text would get the
 * policy of the web app, which lets no script of an app run. This one comes from wherever the web app
 * comes from, and gets the page by message, because the data can be on another server.
 */
export function createAppFrame(): Response {
  return new Response(FRAME_HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `sandbox allow-scripts; ${APP_PAGE_POLICY}; frame-ancestors 'self'`,
      // Or a browser could show the saved one outside a frame.
      "cache-control": "no-store",
    },
  });
}
