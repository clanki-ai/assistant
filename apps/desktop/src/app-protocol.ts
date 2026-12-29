import { hash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";

import { DESKTOP_APP_ORIGIN, desktopAppUpdateApi } from "@clanki/contracts/api/desktop";
import { APP_FRAME_PATH, createAppFrame } from "@clanki/contracts/apps/frame";
import type { Protocol } from "electron";

const SCHEME = new URL(DESKTOP_APP_ORIGIN).protocol.slice(0, -1);

const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** Call it before the app is ready. Pages then get storage and `fetch`, as on `https:`. */
export function registerAppScheme(protocol: Protocol): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
}

/** For the page of a server on this computer, which can ask nothing else of the app. */
export function serveAppUpdate(
  protocol: Protocol,
  getPageOrigin: () => string,
  answer: (request: Request) => Response,
): void {
  protocol.handle(SCHEME, (request) => {
    if (new URL(request.url).pathname !== desktopAppUpdateApi.path) {
      return new Response("Not found", { status: 404 });
    }
    const response = answer(request);
    response.headers.set("access-control-allow-origin", getPageOrigin());
    return response;
  });
}

/**
 * Gives the windows of one Electron session the web app that comes with this app. There is no port, so
 * no other program can ask for anything here, and neither can the windows of other sessions.
 */
export function serveApp(
  protocol: Pick<Protocol, "handle">,
  directory: string,
  answerApi: (request: Request) => Promise<Response>,
): void {
  const html = readFileSync(join(directory, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script(?: type="importmap")?>(.*?)<\/script>/gs)].map(
    ([, script = ""]) => `'sha256-${hash("sha256", script, "base64")}'`,
  );
  // `security.ts` adds the rest, as it does for the pages of a server.
  const policy = `script-src ${["'self'", ...scripts].join(" ")}; frame-ancestors 'none'`;
  // Only what is on this list is read, whatever the path says.
  const files = new Set(
    readdirSync(directory, { recursive: true, encoding: "utf8" }).map((file) =>
      file.replaceAll(sep, "/"),
    ),
  );

  protocol.handle(SCHEME, async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) {
      return answerApi(request);
    }
    if (pathname === APP_FRAME_PATH) {
      return createAppFrame();
    }
    const file = pathname.slice(1);
    const type = TYPES[extname(file)];
    if (type && files.has(file)) {
      return new Response(new Uint8Array(await readFile(join(directory, file))), {
        headers: { "content-type": type },
      });
    }
    return type
      ? new Response("Not found", { status: 404 })
      : new Response(html, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "content-security-policy": policy,
          },
        });
  });
}
