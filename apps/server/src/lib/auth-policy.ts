import { posix } from "node:path";

import type { Method } from "@clanki/contracts/api/contract";
import {
  appApi,
  appQueryApi,
  appsApi,
  changesApi,
  entitiesApi,
  mcpSignInCallbackApi,
  rowsApi,
} from "@clanki/contracts/api/endpoints";

/** Opens, shows and ends sessions, so it checks them itself. */
const SESSION_API_PATH = "/api/session";

/**
 * What a guest may reach of all that needs a session, where the handler gives them only what is in
 * their space. Every other route answers a guest as it answers someone without a session.
 */
const OPEN_TO_GUESTS = new Set([
  `GET ${appsApi.path}`,
  `GET ${appApi.path}`,
  `POST ${appQueryApi.path}`,
  `GET ${entitiesApi.path}`,
  `GET ${rowsApi.path}`,
  `GET ${changesApi.path}`,
]);

export const isOpenToGuests = (method: Method, routePath: string) =>
  OPEN_TO_GUESTS.has(`${method} ${routePath}`);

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
