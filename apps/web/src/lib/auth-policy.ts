/** Opens, shows and ends sessions, so it checks them itself. */
const SESSION_API_PATH = "/api/session";

function decodeFully(path: string): string {
  let current = path;
  try {
    for (
      let next = decodeURIComponent(current);
      next !== current;
      next = decodeURIComponent(next)
    ) {
      current = next;
    }
  } catch {
    // Not valid percent-encoding, so there is nothing further to decode.
  }
  return current;
}

/** The router ignores case and surplus slashes and decodes the path, so every such variant counts. */
export function isApiPath(pathname: string): boolean {
  const path = decodeFully(pathname)
    .replaceAll(/[/\\]+/g, "/")
    .toLowerCase();
  return path === "/api" || path.startsWith("/api/");
}

/** Null for spellings that are not plainly one path, which are therefore never public. */
function toPlainPath(pathname: string): string | null {
  return /[%\\]|\/\//.test(pathname) ? null : pathname.toLowerCase().replace(/\/$/, "");
}

/** Requests for these carry what opens Clanki, so nothing may report them. */
export function isAccessPath(pathname: string): boolean {
  return decodeFully(pathname)
    .replaceAll(/[/\\]+/g, "/")
    .toLowerCase()
    .includes(SESSION_API_PATH);
}

/** Every API path needs a session except the one above. */
export function isProtectedApiPath(pathname: string): boolean {
  return isApiPath(pathname) && toPlainPath(pathname) !== SESSION_API_PATH;
}
