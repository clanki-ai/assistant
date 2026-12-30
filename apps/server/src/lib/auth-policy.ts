import { posix } from "node:path";

import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";

/** Opens, shows and ends sessions, so it checks them itself. */
const SESSION_API_PATH = "/api/session";

/**
 * Who may call what, for every method that is not only for the owner, on any of their devices:
 * - `guest`: also a member of a space. The handler gets the `reach` that it must keep to.
 * - `app`: the owner, in the desktop app or the phone app.
 * - `desktop`: the owner, in the desktop app.
 * - `open`: anyone. The handler checks access itself.
 *
 * Every other route answers a guest as it answers someone without a session.
 */
const EXCEPTIONS = {
  "GET /api/apps": "guest",
  "GET /api/apps/$slug": "guest",
  "POST /api/app-query": "guest",
  "GET /api/entities": "guest",
  "GET /api/entities/$entity/rows": "guest",
  "GET /api/changes": "guest",

  "GET /api/desktop-update": "app",
  "POST /api/desktop-update": "app",
  "PUT /api/desktop-update": "app",
  "POST /api/desktop-update/look": "app",
  "POST /api/mcp-servers": "app",
  "POST /api/mcp-servers/$id/sign-in": "app",
  "GET /api/mcp-sign-in": "app",
  "POST /api/mcp-sign-in": "app",
  "DELETE /api/mcp-sign-in": "app",
  "POST /api/pairing-links": "app",
  "DELETE /api/pairing-links/$id": "app",

  "GET /api/connect": "desktop",
  "PUT /api/connect": "desktop",
  "GET /api/connect/account": "desktop",
  "POST /api/connect/account": "desktop",
  "DELETE /api/connect/account": "desktop",
  "GET /api/tailscale": "desktop",
  "PUT /api/tailscale": "desktop",

  "GET /api/session": "open",
  "POST /api/session": "open",
  "DELETE /api/session": "open",
  "GET /api/mcp-sign-in/callback": "open",
} as const;
type Exceptions = typeof EXCEPTIONS;

export type Access = "owner" | Exceptions[keyof Exceptions];

/** Of a path that the compiler knows, so that a handler gets only what its access allows. */
export type AccessOf<Name extends string, Path extends string> = string extends Path
  ? Access
  : `${Name} ${Path}` extends infer Route extends keyof Exceptions
    ? Exceptions[Route]
    : "owner";

const isException = (route: string): route is keyof Exceptions => Object.hasOwn(EXCEPTIONS, route);

export function getAccess<Name extends string, Path extends string>(
  method: Name,
  routePath: Path,
): AccessOf<Name, Path>;
export function getAccess(method: string, routePath: string): Access {
  const route = `${method} ${routePath}`;
  return isException(route) ? EXCEPTIONS[route] : "owner";
}

/**
 * Where requests through Connect go to. The server gives it to them itself, so a device cannot claim
 * another host, and no name leads to it, so a request over the network cannot claim this one.
 */
export const TUNNEL_ORIGIN = "https://connect.invalid";

/** Only after the check of the host, which refuses this one to requests over the network. */
export function isTunnelled(request: Request): boolean {
  return new URL(request.url).origin === TUNNEL_ORIGIN;
}

/** Only ASCII, which is all that the paths of the API have. */
function decodeFully(path: string): string {
  let current = path;
  let previous;
  do {
    previous = current;
    // `%2541` is `%41` encoded once more.
    current = previous.replaceAll(/%(?:25)*([0-7][\da-f])/gi, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    );
  } while (current !== previous);
  return current;
}

/** More than `findRoute` accepts, because what is no route also needs a check of the session. */
export function isApiPath(pathname: string): boolean {
  const path = decodeFully(pathname)
    .replaceAll(/[\p{Cc}\s]/gu, "")
    .replaceAll(/[/\\]+/g, "/")
    .toLowerCase();
  return [path, posix.normalize(path)].some((name) => name === "/api" || name.startsWith("/api/"));
}

/** Null for spellings that are not plainly one path, which are therefore never public. */
function toPlainPath(pathname: string): string | null {
  return /[%\\]|\/\//.test(pathname) ? null : pathname.toLowerCase().replace(/\/$/, "");
}

/**
 * The browser that comes back from the sign-in of an MCP server has no session. The route checks the
 * one-time `state` instead. Only on this computer, where the user signed in.
 */
function isMcpCallback({ method }: Request, path: string | null, hostname: string): boolean {
  return method === "GET" && hostname === "127.0.0.1" && path === mcpSignInCallbackApi.path;
}

export function isProtectedApiRequest(request: Request): boolean {
  const { pathname, hostname } = new URL(request.url);
  const path = toPlainPath(pathname);
  return (
    isApiPath(pathname) && path !== SESSION_API_PATH && !isMcpCallback(request, path, hostname)
  );
}
