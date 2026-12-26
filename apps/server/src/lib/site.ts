import { readFileSync } from "node:fs";
import { join } from "node:path";

import { staticMiddleware } from "srvx/static";

/** The part of the server that is the same for everyone: the page and the files it loads. */
export type Site = {
  answer: (request: Request) => Promise<Response>;
  /** The scripts inside the page, which may run. Null when any may, as Vite adds some of its own. */
  inlineScripts: string[] | null;
};

/** Whether someone opens an address, rather than a page that loads a file which does not exist. */
function opensPage(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "*/*";
  return (
    !new URL(request.url).pathname.startsWith("/assets/") &&
    (accept === "*/*" || accept.includes("text/html"))
  );
}

/** Serves the build of `apps/web`. Which pages exist is known only in the browser. */
export function createBuiltSite(directory: string): Site {
  const html = readFileSync(join(directory, "index.html"), "utf8");
  const sendPage = () =>
    // Its files have other names in the next build, so the browser must ask for it every time.
    new Response(html, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
    });
  const sendFile = staticMiddleware({ dir: directory, renderHTML: sendPage });

  return {
    inlineScripts: [...html.matchAll(/<script>(.*?)<\/script>/gs)].map(([, script = ""]) => script),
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
