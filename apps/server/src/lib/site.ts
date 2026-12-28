import { readFileSync } from "node:fs";
import { join } from "node:path";

import { staticMiddleware } from "srvx/static";

export type Site = {
  answer: (request: Request) => Promise<Response>;
  /** Null when any may run, as Vite adds some of its own. */
  inlineScripts: string[] | null;
};

function opensPage(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "*/*";
  return (
    !new URL(request.url).pathname.startsWith("/assets/") &&
    (accept === "*/*" || accept.includes("text/html"))
  );
}

export function createBuiltSite(directory: string): Site {
  const html = readFileSync(join(directory, "index.html"), "utf8");
  const sendPage = () =>
    // Its files have other names in the next build, so the browser must ask for it every time.
    new Response(html, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
    });
  const sendFile = staticMiddleware({ dir: directory, renderHTML: sendPage });

  return {
    inlineScripts: [...html.matchAll(/<script(?: type="importmap")?>(.*?)<\/script>/gs)].map(
      ([, script = ""]) => script,
    ),
    answer: async (request) => {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
      }
      return sendFile(request, () =>
        opensPage(request) ? sendPage() : new Response("Not found", { status: 404 }),
      );
    },
  };
}
