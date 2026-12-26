import { posix } from "node:path";

/** Opens, shows and ends sessions, so it checks them itself. */
const SESSION_API_PATH = "/api/session";

/** Only ASCII, which is all that the paths of the API have. The rest of the path can be anything. */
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

/**
 * Whether any reading of the path leads to the API: in any case, encoded any number of times, and with
 * surplus slashes, dots, spaces or control characters. More than `findRoute` accepts, because what is
 * no route must get the answer of the API, after its check of the session.
 */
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

/** Every API path needs a session except the one above. */
export function isProtectedApiPath(pathname: string): boolean {
  return isApiPath(pathname) && toPlainPath(pathname) !== SESSION_API_PATH;
}
