/**
 * Shows a page when the computer that runs Clanki cannot be reached. It stores nothing: no page, no
 * answer of the server and no data of the owner. Everything but opening a page passes it by.
 */
const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Clanki</title>
    <style>
      :root { color-scheme: light dark; }
      body { margin: 0; min-height: 100dvh; display: grid; place-content: center; gap: 1rem;
        padding: 1.5rem; box-sizing: border-box; text-align: center;
        font: 1rem/1.5 system-ui, sans-serif; }
      h1 { margin: 0; font-size: 1.25rem; }
      p { margin: 0; }
      a { justify-self: center; padding: 0.75rem 1.25rem; border: 1px solid; border-radius: 999px;
        color: inherit; text-decoration: none; }
    </style>
  </head>
  <body>
    <h1>Clanki cannot reach your Mac</h1>
    <p>Is Tailscale connected on this phone, and is Clanki open on the Mac?</p>
    <a href="">Try again</a>
  </body>
</html>`;

const showPage = () =>
  new Response(PAGE, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });

/**
 * @typedef {{ request: Request, respondWith(answer: Promise<Response>): void }} FetchEvent
 * @type {{ addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void }}
 */
const worker = self;

worker.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") {
    event.respondWith(
      // Tailscale answers with 502 when the Mac is on but Clanki is not.
      fetch(event.request).then(
        (response) => (response.status === 502 ? showPage() : response),
        showPage,
      ),
    );
  }
});
