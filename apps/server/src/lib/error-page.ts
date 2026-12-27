import { isApiPath } from "#/lib/auth-policy.ts";

const STYLE = `
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
  body { display: grid; place-content: center; min-height: 100dvh; margin: 0; }
  main { max-width: 32rem; padding: 1.5rem; }
  h1 { font-size: 1.5rem; margin: 0 0 0.5rem; }
  code { overflow-wrap: anywhere; }
  a { display: inline-block; margin-top: 0.5rem; padding: 0.4rem 1rem; border: 1px solid; border-radius: 1rem; color: inherit; text-decoration: none; }
  @media (pointer: coarse) { a { padding-block: 0.7rem; } }
`;

function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (character) => `&#${character.codePointAt(0)};`);
}

export function wantsPage(request: Request): boolean {
  return (
    request.headers.get("accept")?.includes("text/html") === true &&
    !isApiPath(new URL(request.url).pathname)
  );
}

function createPage(title: string, body: string, status: number): Response {
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Clanki</title>
    <style>${STYLE}</style>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(title)}</h1>
      ${body}
    </main>
  </body>
</html>
`;
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export function createMessagePage(title: string, message: string, status: number): Response {
  return createPage(title, `<p>${escapeHtml(message)}</p>`, status);
}

/** Works without the rest of the app, which may be what is broken. Why it broke is in the log. */
export function createErrorPage(logFile: string | undefined): Response {
  const log = logFile
    ? `The reason is in its log:<br><code>${escapeHtml(logFile)}</code>`
    : "The reason is in the output of its server.";
  return createPage(
    "Clanki could not start this page",
    `<p>${log}</p>\n      <a href="">Try again</a>`,
    500,
  );
}
